// ==========================================================================
// AntinKuntin - Supabase Client, Account Score Sync & Realtime Core Services
// Project: antinkuntin
// Admin: yasarlovesf1@gmail.com
// ==========================================================================

const SUPABASE_URL = 'https://nbmlhantvsaulrhmteup.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_ZQw35j-NLObn2HWjTlI1RA_7Qu36Srq';
const ADMIN_EMAIL = 'yasarlovesf1@gmail.com';

// Merkezi Oyun Kataloğu (Yeni oyun eklendiğinde buraya da eklenmelidir)
const GAME_CATALOG = {
  'potatobros': {
    id: 'potatobros',
    title: 'PotatoBros: Arena Hayatta Kalma',
    shortTitle: 'PotatoBros Arena',
    emoji: '🥔',
    unit: 'Dalga'
  },
  'metrobuse-bin': {
    id: 'metrobuse-bin',
    title: 'Metrobüse Binme Simülatörü',
    shortTitle: 'Zincirlikuyu Metrobüs',
    emoji: '🚌',
    unit: 'Adım'
  },
  'kum-havuzu': {
    id: 'kum-havuzu',
    title: 'Piksel Kum Havuzu (Sandboxels)',
    shortTitle: 'Kum Havuzu',
    emoji: '⏳',
    unit: 'Piksel'
  },
  'para-harca': {
    id: 'para-harca',
    title: 'Türk Zengini Serveti Bitir',
    shortTitle: 'Türk Zengini',
    emoji: '💸',
    unit: 'Milyon ₺'
  },
  'asgari-karsilastir': {
    id: 'asgari-karsilastir',
    title: 'Maaşınla Ne Alabiliyorsun?',
    shortTitle: 'Maaş Kıyaslama',
    emoji: '🪙',
    unit: 'Simit'
  },
  'memleket-carki': {
    id: 'memleket-carki',
    title: 'Memleket Dedikodu Çarkı',
    shortTitle: 'Memleket Çarkı',
    emoji: '🎡',
    unit: 'Çevirme'
  },
  'wordify': {
    id: 'wordify',
    title: 'Wordify — Konulu Kelime Oyunu',
    shortTitle: 'Wordify Kelime',
    emoji: '🔤',
    unit: 'Puan'
  }
};

// Global Supabase client instance
let _supabaseInstance = null;
let _presenceChannel = null;
let _scoreChannel = null;
let _presenceListeners = [];
let _currentPresenceState = [];

function getSupabase() {
  if (!_supabaseInstance && window.supabase && window.supabase.createClient) {
    try {
      _supabaseInstance = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true
        }
      });
    } catch (e) {
      console.warn('Supabase başlatılırken hata:', e);
    }
  }
  return _supabaseInstance;
}

window.AntinDB = {
  get client() {
    return getSupabase();
  },

  ADMIN_EMAIL: ADMIN_EMAIL,
  GAME_CATALOG: GAME_CATALOG,

  getGameMeta(gameId) {
    return GAME_CATALOG[gameId] || {
      id: gameId,
      title: gameId,
      shortTitle: gameId,
      emoji: '🎮',
      unit: 'Puan'
    };
  },

  // Admin kontrolü
  isAdmin(user) {
    if (!user) return false;
    const email = (user.email || '').toLowerCase().trim();
    return email === ADMIN_EMAIL.toLowerCase();
  },

  // Aktif oturumu oku
  getActiveUser() {
    try {
      const raw = localStorage.getItem('antinkuntin_current_session');
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  },

  // Aktif kullanıcının (veya misafirin) oyun skorlarını getir
  getAccountScores() {
    const user = this.getActiveUser();
    if (user && user.scores && typeof user.scores === 'object') {
      return user.scores;
    }
    try {
      const raw = localStorage.getItem('antinkuntin_guest_scores');
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  },

  getUserBestScore(gameId) {
    const scores = this.getAccountScores();
    return scores[gameId] ? (scores[gameId].best || 0) : 0;
  },

  // Skoru aktif hesabın (ve Supabase user_metadata.scores) içine kaydet
  async saveAccountScore(gameId, score) {
    const cleanScore = Math.max(0, parseInt(score, 10) || 0);
    const meta = this.getGameMeta(gameId);
    const user = this.getActiveUser();

    if (user) {
      const scores = (user.scores && typeof user.scores === 'object') ? { ...user.scores } : {};
      const prev = scores[gameId] || { best: 0, last: 0, plays: 0 };
      const isNewRecord = cleanScore > (prev.best || 0);

      scores[gameId] = {
        best: Math.max(prev.best || 0, cleanScore),
        last: cleanScore,
        plays: (prev.plays || 0) + 1,
        unit: meta.unit,
        updatedAt: new Date().toISOString()
      };
      user.scores = scores;

      // Yerel oturum & kayıtlı kullanıcı listesini güncelle
      try {
        localStorage.setItem('antinkuntin_current_session', JSON.stringify(user));
        const rawUsers = localStorage.getItem('antinkuntin_registered_users');
        const users = rawUsers ? JSON.parse(rawUsers) : [];
        const idx = users.findIndex(u =>
          (user.id && u.id === user.id) ||
          (user.email && u.email && u.email.toLowerCase() === user.email.toLowerCase())
        );
        if (idx !== -1) {
          users[idx] = { ...users[idx], scores: scores };
        } else {
          users.push(user);
        }
        localStorage.setItem('antinkuntin_registered_users', JSON.stringify(users));
      } catch (e) {}

      // Supabase Auth user_metadata.scores bulut senkronizasyonu
      const sb = getSupabase();
      if (sb && sb.auth) {
        try {
          const { data } = await sb.auth.getUser();
          if (data && data.user) {
            const remoteScores = (data.user.user_metadata && data.user.user_metadata.scores) || {};
            const mergedScores = { ...remoteScores };
            const rPrev = mergedScores[gameId] || { best: 0, plays: 0 };
            mergedScores[gameId] = {
              best: Math.max(rPrev.best || 0, scores[gameId].best),
              last: cleanScore,
              plays: Math.max(rPrev.plays || 0, scores[gameId].plays),
              unit: meta.unit,
              updatedAt: new Date().toISOString()
            };
            await sb.auth.updateUser({
              data: {
                username: user.username,
                favorites: user.favorites || [],
                scores: mergedScores
              }
            });
          }
        } catch (err) {
          console.warn('Supabase hesap skor senkronizasyon uyarısı:', err);
        }
      }

      return { ...scores[gameId], isNewRecord, syncedToAccount: true };
    } else {
      // Misafir skoru yerel kaydet (Giriş yapınca hesaba aktarılır)
      const guestScores = this.getAccountScores();
      const prev = guestScores[gameId] || { best: 0, last: 0, plays: 0 };
      const isNewRecord = cleanScore > (prev.best || 0);
      guestScores[gameId] = {
        best: Math.max(prev.best || 0, cleanScore),
        last: cleanScore,
        plays: (prev.plays || 0) + 1,
        unit: meta.unit,
        updatedAt: new Date().toISOString()
      };
      try {
        localStorage.setItem('antinkuntin_guest_scores', JSON.stringify(guestScores));
      } catch (e) {}
      return { ...guestScores[gameId], isNewRecord, syncedToAccount: false };
    }
  },

  // ------------------------------------------------------------------------
  // Liderlik Tablosu (Leaderboard) Servisleri
  // ------------------------------------------------------------------------
  async saveScore(gameId, playerName, score) {
    const cleanScore = Math.max(0, parseInt(score, 10) || 0);
    const activeUser = this.getActiveUser();
    const fallbackName = activeUser
      ? (activeUser.username || (activeUser.email ? activeUser.email.split('@')[0] : 'Oyuncu'))
      : 'Anonim Oyuncu';
    const cleanName = ((playerName || '').trim() || fallbackName).slice(0, 30);

    // Önce hesaba (veya misafir depolamasına) skoru kaydet
    const accountResult = await this.saveAccountScore(gameId, cleanScore);

    const sb = getSupabase();
    if (!sb) {
      console.warn('Supabase bağlı değil, skor yalnızca hesaba/yerele kaydedildi.');
      return { success: false, error: 'Veritabanı bağlı değil', accountResult };
    }

    try {
      const { data, error } = await sb
        .from('leaderboard')
        .insert([
          {
            game_id: gameId,
            player_name: cleanName,
            score: cleanScore
          }
        ])
        .select();

      if (error) throw error;
      return { success: true, data, accountResult };
    } catch (err) {
      console.error('Skor kaydetme hatası:', err);
      return { success: false, error: err.message, accountResult };
    }
  },

  async getTopScores(gameId, limit = 10) {
    const sb = getSupabase();
    if (!sb) return { success: false, data: [] };

    try {
      let query = sb
        .from('leaderboard')
        .select('*');

      if (gameId && gameId !== 'all') {
        query = query.eq('game_id', gameId);
      }

      const { data, error } = await query
        .order('score', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return { success: true, data: data || [] };
    } catch (err) {
      console.error('Skor listesi çekme hatası:', err);
      return { success: false, data: [] };
    }
  },

  async getAllScores(limit = 500, gameId = null) {
    const sb = getSupabase();
    if (!sb) return { success: false, data: [] };

    try {
      let query = sb
        .from('leaderboard')
        .select('*');

      if (gameId && gameId !== 'all') {
        query = query.eq('game_id', gameId);
      }

      const { data, error } = await query
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return { success: true, data: data || [] };
    } catch (err) {
      console.error('Tüm skorları çekme hatası:', err);
      return { success: false, data: [], error: err.message };
    }
  },

  async deleteScore(id) {
    const sb = getSupabase();
    if (!sb) return { success: false, error: 'Supabase bağlı değil' };

    try {
      const { data, error } = await sb
        .from('leaderboard')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return { success: true, data };
    } catch (err) {
      console.error('Skor silme hatası:', err);
      return { success: false, error: err.message };
    }
  },

  // Canlı Skor Akışı Dinleyicisi (Realtime Postgres Changes)
  subscribeToScores(callback) {
    const sb = getSupabase();
    if (!sb || _scoreChannel) return;

    try {
      _scoreChannel = sb
        .channel('public:leaderboard')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'leaderboard' },
          (payload) => {
            if (typeof callback === 'function') {
              callback(payload);
            }
          }
        )
        .subscribe();
    } catch (e) {
      console.warn('Realtime skor dinleme hatası:', e);
    }
  },

  // ------------------------------------------------------------------------
  // Tüm Oyunlar İçin Evrensel Skor Kaydetme & Liderlik Çubuğu
  // (Yeni eklenen oyunlarda tek satırla kullanılabilir)
  // ------------------------------------------------------------------------
  mountGameScoreBar(options = {}) {
    const gameId = options.gameId;
    if (!gameId) return;

    const meta = this.getGameMeta(gameId);
    const unit = options.unit || meta.unit;
    const getScore = typeof options.getScore === 'function' ? options.getScore : () => 0;

    // Presence'ı da otomatik başlat
    if (options.initPresence !== false) {
      this.initPresence({ page: meta.shortTitle });
    }

    if (document.getElementById('antinScoreWidgetRoot')) return;

    const style = document.createElement('style');
    style.textContent = `
      #antinScoreWidgetRoot {
        position: fixed;
        bottom: 16px;
        right: 16px;
        z-index: 99990;
        font-family: 'Outfit', -apple-system, BlinkMacSystemFont, sans-serif;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 8px;
      }
      .antin-sw-bar {
        display: flex;
        align-items: center;
        gap: 8px;
        background: rgba(15, 23, 42, 0.92);
        color: #f8fafc;
        border: 1px solid rgba(56, 189, 248, 0.45);
        border-radius: 999px;
        padding: 6px 8px 6px 14px;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
        backdrop-filter: blur(10px);
        font-size: 13px;
      }
      .antin-sw-best {
        color: #fbbf24;
        font-weight: 800;
        white-space: nowrap;
      }
      .antin-sw-btn {
        border: none;
        border-radius: 999px;
        padding: 7px 13px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 800;
        cursor: pointer;
        transition: transform 0.15s, opacity 0.15s;
        white-space: nowrap;
      }
      .antin-sw-btn:active { transform: scale(0.95); }
      .antin-sw-save {
        background: linear-gradient(135deg, #10b981, #059669);
        color: #ffffff;
      }
      .antin-sw-lb {
        background: rgba(255, 255, 255, 0.14);
        color: #e2e8f0;
      }
      .antin-sw-modal {
        display: none;
        position: fixed;
        inset: 0;
        z-index: 99999;
        background: rgba(15, 23, 42, 0.65);
        backdrop-filter: blur(4px);
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .antin-sw-modal.open { display: flex; }
      .antin-sw-card {
        background: #ffffff;
        color: #0f172a;
        width: 100%;
        max-width: 420px;
        border-radius: 20px;
        padding: 22px;
        box-shadow: 0 20px 50px rgba(0,0,0,0.35);
        text-align: left;
      }
      .antin-sw-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 14px;
        padding-bottom: 10px;
        border-bottom: 1px solid #e2e8f0;
      }
      .antin-sw-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        max-height: 300px;
        overflow-y: auto;
      }
      .antin-sw-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 9px 12px;
        background: #f8fafc;
        border-radius: 10px;
        font-size: 14px;
        font-weight: 700;
      }
      @media (max-width: 600px) {
        #antinScoreWidgetRoot { right: 10px; bottom: 10px; }
        .antin-sw-bar { padding: 5px 6px 5px 10px; font-size: 12px; gap: 5px; }
      }
    `;
    document.head.appendChild(style);

    const root = document.createElement('div');
    root.id = 'antinScoreWidgetRoot';

    const updateBestBadge = () => {
      const best = this.getUserBestScore(gameId);
      const badgeEl = document.getElementById('antinSwBest');
      if (badgeEl) {
        badgeEl.textContent = `🏆 ${best.toLocaleString('tr-TR')} ${unit}`;
      }
    };

    root.innerHTML = `
      <div class="antin-sw-bar">
        <span class="antin-sw-best" id="antinSwBest">🏆 0 ${unit}</span>
        <button type="button" class="antin-sw-btn antin-sw-save" id="antinSwSaveBtn">💾 Skoru Kaydet</button>
        <button type="button" class="antin-sw-btn antin-sw-lb" id="antinSwLbBtn">🏆 Sıralama</button>
      </div>
    `;
    document.body.appendChild(root);

    const modal = document.createElement('div');
    modal.className = 'antin-sw-modal';
    modal.id = 'antinSwModal';
    modal.innerHTML = `
      <div class="antin-sw-card">
        <div class="antin-sw-head">
          <strong style="font-size: 1.1rem;">${meta.emoji} ${meta.shortTitle} — Top 10</strong>
          <button type="button" id="antinSwCloseBtn" style="background:none;border:none;font-size:22px;cursor:pointer;color:#64748b;">&times;</button>
        </div>
        <div id="antinSwAccountHint" style="font-size:12px;color:#64748b;margin-bottom:10px;"></div>
        <div class="antin-sw-list" id="antinSwList">Yükleniyor...</div>
      </div>
    `;
    document.body.appendChild(modal);

    updateBestBadge();

    const saveBtn = document.getElementById('antinSwSaveBtn');
    const lbBtn = document.getElementById('antinSwLbBtn');
    const closeBtn = document.getElementById('antinSwCloseBtn');
    const listEl = document.getElementById('antinSwList');
    const hintEl = document.getElementById('antinSwAccountHint');

    saveBtn.addEventListener('click', async () => {
      const val = Math.max(0, Math.round(Number(getScore()) || 0));
      if (val <= 0) {
        saveBtn.textContent = 'Önce puan kazan!';
        setTimeout(() => { saveBtn.textContent = '💾 Skoru Kaydet'; }, 1600);
        return;
      }

      const activeUser = this.getActiveUser();
      let playerName = activeUser
        ? (activeUser.username || activeUser.email.split('@')[0])
        : (localStorage.getItem('antinkuntin_player_name') || '');

      if (!playerName) {
        playerName = prompt('Liderlik tablosu için oyuncu adını yaz:', 'Oyuncu') || 'Anonim Oyuncu';
      }
      localStorage.setItem('antinkuntin_player_name', playerName.trim());

      saveBtn.disabled = true;
      saveBtn.textContent = 'Kaydediliyor...';
      const res = await this.saveScore(gameId, playerName, val);
      updateBestBadge();

      if (res.success) {
        saveBtn.textContent = `✅ Kaydedildi (${val})`;
      } else {
        saveBtn.textContent = '✅ Hesaba Kaydedildi';
      }
      setTimeout(() => {
        saveBtn.disabled = false;
        saveBtn.textContent = '💾 Skoru Kaydet';
      }, 2200);
    });

    const openLeaderboard = async () => {
      modal.classList.add('open');
      const user = this.getActiveUser();
      const best = this.getUserBestScore(gameId);
      hintEl.textContent = user
        ? `Hesap: ${user.username || user.email} • En iyi skorun: ${best.toLocaleString('tr-TR')} ${unit}`
        : `Misafir Modu • En iyi skorun: ${best.toLocaleString('tr-TR')} ${unit} (Hesapla giriş yapınca kalıcı olur)`;

      listEl.innerHTML = '<div style="text-align:center;padding:20px;color:#64748b;">Skorlar yükleniyor...</div>';
      const res = await this.getTopScores(gameId, 10);
      if (!res.success || !res.data || res.data.length === 0) {
        listEl.innerHTML = '<div style="text-align:center;padding:20px;color:#64748b;">Henüz kayıtlı skor yok. İlk sen ol!</div>';
        return;
      }
      listEl.innerHTML = res.data.map((item, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}.`;
        const safeName = String(item.player_name || 'Anonim').replace(/[<>&"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
        return `
          <div class="antin-sw-row">
            <span>${medal} ${safeName}</span>
            <span style="color:#0284c7;">${Number(item.score).toLocaleString('tr-TR')} ${unit}</span>
          </div>
        `;
      }).join('');
    };

    lbBtn.addEventListener('click', openLeaderboard);
    closeBtn.addEventListener('click', () => modal.classList.remove('open'));
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.remove('open'); });
  },

  // ------------------------------------------------------------------------
  // Canlı Oyuncu Takibi (Realtime Presence) Servisi
  // ------------------------------------------------------------------------
  initPresence(pageInfo = {}) {
    const sb = getSupabase();
    if (!sb) return;

    if (_presenceChannel) {
      return;
    }

    try {
      const userSession = this.getActiveUser();

      const clientId = (userSession && userSession.id)
        ? userSession.id
        : 'guest_' + Math.random().toString(36).substring(2, 9);

      const displayName = (userSession && (userSession.username || userSession.email))
        ? (userSession.username || userSession.email.split('@')[0])
        : 'Oyuncu #' + clientId.slice(-4);

      const email = userSession ? userSession.email : null;
      const isAdminUser = this.isAdmin(userSession);

      _presenceChannel = sb.channel('antin-realtime-presence', {
        config: {
          presence: { key: clientId }
        }
      });

      _presenceChannel
        .on('presence', { event: 'sync' }, () => {
          const state = _presenceChannel.presenceState();
          const list = [];
          for (const key in state) {
            const presences = state[key];
            if (Array.isArray(presences) && presences.length > 0) {
              list.push(presences[0]);
            }
          }
          _currentPresenceState = list;
          _presenceListeners.forEach(fn => {
            try { fn(list); } catch (err) {}
          });
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await _presenceChannel.track({
              clientId: clientId,
              name: displayName,
              email: email,
              isAdmin: isAdminUser,
              page: pageInfo.page || 'Ana Sayfa',
              device: /Mobi|Android/i.test(navigator.userAgent) ? 'Mobil' : 'Masaüstü',
              joinedAt: new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
              timestamp: Date.now()
            });
          }
        });
    } catch (e) {
      console.warn('Presence başlatılamadı:', e);
    }
  },

  onPresenceUpdate(callback) {
    if (typeof callback === 'function') {
      _presenceListeners.push(callback);
      if (_currentPresenceState.length > 0) {
        callback(_currentPresenceState);
      }
    }
  },

  getLivePlayers() {
    return _currentPresenceState;
  },

  // ------------------------------------------------------------------------
  // Sistem Duyuru & Genel Kontrol Servisi
  // ------------------------------------------------------------------------
  BROADCAST_STORAGE_KEY: 'antinkuntin_live_broadcast',

  setBroadcast(text, active = true) {
    const data = {
      text: (text || '').trim(),
      active: !!active,
      updatedAt: new Date().toISOString(),
      updatedBy: ADMIN_EMAIL
    };
    localStorage.setItem(this.BROADCAST_STORAGE_KEY, JSON.stringify(data));
    window.dispatchEvent(new CustomEvent('antin_broadcast_changed', { detail: data }));
    return data;
  },

  getBroadcast() {
    try {
      const raw = localStorage.getItem(this.BROADCAST_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }
};
