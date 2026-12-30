/* ==========================================================
   テリーのワンダーランドSP 人生縛り 冒険の書
   app.js - すべてのロジック（純粋なJavaScript / 依存なし）
   ----------------------------------------------------------
   構成：
   1. 定数・状態
   2. ユーティリティ
   3. ストレージ（保存/読込/容量エラー）
   4. データ操作（名簿/追悼/履歴）
   5. 画面描画
   6. ルーレット
   7. モーダル/トースト
   8. 画像圧縮
   9. インポート/エクスポート/サンプル/リセット
   10. イベント初期化
   ========================================================== */

(function () {
  'use strict';

  // ----------------------------------------------------------
  // 1. 定数・状態
  // ----------------------------------------------------------
  var STORAGE_KEY = 'terry-sp-life-bind-v1';
  var APP_VERSION = 1;
  var MAX_IMAGE_SIZE = 360;      // 画像の長辺(px)
  var IMAGE_QUALITY = 0.82;      // JPEG圧縮品質
  var SPIN_DURATION = 1800;      // ルーレット演出の時間(ms)
  var SPIN_INTERVAL = 70;        // ルーレット表示切替間隔(ms)

  /** @type {{version:number, monsters:Array, memorials:Array, pairings:Array, settings:Object}} */
  var state = createEmptyState();

  // ルーレットの現在選択
  var currentPair = {
    maleId: null,
    femaleId: null
  };

  // ルーレット演出の管理
  var spinState = {
    running: false,
    token: 0,
    timers: []
  };

  // 確認モーダルの解決関数
  var confirmResolver = null;

  // 追悼モーダルでアップロード中の画像DataURL
  var pendingMemorialImage = null;

  // ----------------------------------------------------------
  // 2. ユーティリティ
  // ----------------------------------------------------------

  /** 一意IDを生成 */
  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
  }

  /** 現在日時をISO文字列で返す */
  function nowISO() {
    return new Date().toISOString();
  }

  /** ISO文字列を見やすい日時にする */
  function formatDateTime(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '-';
    var y = d.getFullYear();
    var m = pad2(d.getMonth() + 1);
    var day = pad2(d.getDate());
    var hh = pad2(d.getHours());
    var mm = pad2(d.getMinutes());
    return y + '/' + m + '/' + day + ' ' + hh + ':' + mm;
  }

  /** 日付のみ表示 */
  function formatDate(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '-';
    return d.getFullYear() + '/' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate());
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  /** 文字列を安全にトリム（null/undefined対応） */
  function safeStr(v) {
    if (v === null || v === undefined) return '';
    return String(v).trim();
  }

  /** HTMLエスケープ（innerHTMLを使う必要がある箇所向け） */
  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /** 数値をパース（無効ならnull） */
  function parseLevel(value) {
    var s = safeStr(value);
    if (s === '') return null;
    var n = parseInt(s, 10);
    if (isNaN(n)) return null;
    if (n < 1) n = 1;
    if (n > 99) n = 99;
    return n;
  }

  /** 性別の表示ラベル */
  function sexLabel(sex) {
    switch (sex) {
      case 'male': return '♂';
      case 'female': return '♀';
      case 'bisexual': return '♂♀';
      default: return '？';
    }
  }

  /** 性別の日本語 */
  function sexText(sex) {
    switch (sex) {
      case 'male': return '♂ オス';
      case 'female': return '♀ メス';
      case 'bisexual': return '♂♀ 両性';
      case 'unknown': return '不明';
      default: return '不明';
    }
  }

  /** 性別バッジのクラス */
  function sexBadgeClass(sex) {
    switch (sex) {
      case 'male': return 'sex-male';
      case 'female': return 'sex-female';
      case 'bisexual': return 'sex-bisexual';
      default: return 'sex-unknown';
    }
  }

  /** モンスター表示名（種族付き） */
  function monsterDisplayName(monster) {
    if (!monster) return '不明';
    return monster.name || '（名無し）';
  }

  /** モンスター詳細テキスト */
  function monsterDetailText(monster) {
    if (!monster) return '';
    var parts = [];
    if (monster.species) parts.push(monster.species);
    parts.push(sexLabel(monster.sex));
    if (monster.level !== null && monster.level !== undefined) parts.push('Lv' + monster.level);
    return parts.join(' / ');
  }

  /** 配列をシャッフルせずランダムに1件選ぶ */
  function pickRandom(arr) {
    if (!arr || arr.length === 0) return null;
    return arr[Math.floor(Math.random() * arr.length)];
  }

  /** DOM要素を取得（存在しない場合もnull） */
  function $(id) {
    return document.getElementById(id);
  }

  /** 要素のテキストを設定 */
  function setText(id, text) {
    var el = $(id);
    if (el) el.textContent = text;
  }

  /** トースト表示 */
  function showToast(message, type) {
    var container = $('toastContainer');
    if (!container) return;
    var el = document.createElement('div');
    el.className = 'toast is-' + (type || 'info');
    el.textContent = message;
    container.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3200);
  }

  /** フォームフィードバック表示 */
  function showFormFeedback(id, message, isSuccess) {
    var el = $(id);
    if (!el) return;
    el.textContent = message || '';
    if (isSuccess) {
      el.classList.add('is-success');
    } else {
      el.classList.remove('is-success');
    }
  }

  // ----------------------------------------------------------
  // 3. ストレージ（保存/読込/容量エラー）
  // ----------------------------------------------------------

  /** 空の初期状態を作る */
  function createEmptyState() {
    return {
      version: APP_VERSION,
      monsters: [],
      memorials: [],
      pairings: [],
      settings: {
        compactMode: false,
        rosterFilterSex: 'all',
        rosterFilterTargetOnly: false,
        memorialSort: 'newest'
      }
    };
  }

  /** localStorageから読み込む */
  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        state = createEmptyState();
        return;
      }
      var parsed = JSON.parse(raw);
      state = normalizeState(parsed);
    } catch (e) {
      console.error('読み込みエラー:', e);
      state = createEmptyState();
      showToast('保存データの読み込みに失敗したため、初期状態で起動しました。', 'error');
    }
  }

  /** 状態オブジェクトを正規化（壊れた値を安全に補正） */
  function normalizeState(data) {
    var base = createEmptyState();
    if (!data || typeof data !== 'object') return base;

    base.version = APP_VERSION;
    base.monsters = Array.isArray(data.monsters) ? data.monsters.map(normalizeMonster).filter(Boolean) : [];
    base.memorials = Array.isArray(data.memorials) ? data.memorials.map(normalizeMemorial).filter(Boolean) : [];
    base.pairings = Array.isArray(data.pairings) ? data.pairings.map(normalizePairing).filter(Boolean) : [];

    if (data.settings && typeof data.settings === 'object') {
      base.settings.compactMode = !!data.settings.compactMode;
      base.settings.rosterFilterSex = ['all', 'male', 'female', 'bisexual'].indexOf(data.settings.rosterFilterSex) !== -1
        ? data.settings.rosterFilterSex : 'all';
      base.settings.rosterFilterTargetOnly = !!data.settings.rosterFilterTargetOnly;
      base.settings.memorialSort = ['newest', 'oldest', 'part'].indexOf(data.settings.memorialSort) !== -1
        ? data.settings.memorialSort : 'newest';
    }
    return base;
  }

  var MONSTER_MEMO_MAX = 200;

  /** モンスター1件を正規化 */
  function normalizeMonster(m) {
    if (!m || typeof m !== 'object') return null;
    var name = safeStr(m.name);
    if (!name) return null;
    var sex = ['male', 'female', 'bisexual'].indexOf(m.sex) !== -1 ? m.sex : 'male';
    return {
      id: safeStr(m.id) || uid('mon'),
      name: name.slice(0, 30),
      species: safeStr(m.species).slice(0, 30),
      sex: sex,
      level: parseLevel(m.level),
      memo: safeStr(m.memo).slice(0, MONSTER_MEMO_MAX),
      rouletteTarget: m.rouletteTarget !== false,
      createdAt: safeStr(m.createdAt) || nowISO(),
      updatedAt: safeStr(m.updatedAt) || nowISO()
    };
  }

  /** 追悼1件を正規化 */
  function normalizeMemorial(m) {
    if (!m || typeof m !== 'object') return null;
    var name = safeStr(m.name);
    if (!name) return null;
    var sex = ['male', 'female', 'bisexual', 'unknown'].indexOf(m.sex) !== -1 ? m.sex : 'unknown';
    return {
      id: safeStr(m.id) || uid('mem'),
      originalMonsterId: safeStr(m.originalMonsterId),
      name: name.slice(0, 30),
      species: safeStr(m.species).slice(0, 30),
      sex: sex,
      level: parseLevel(m.level),
      part: safeStr(m.part).slice(0, 20),
      place: safeStr(m.place).slice(0, 40),
      cause: safeStr(m.cause).slice(0, 120),
      imageData: typeof m.imageData === 'string' && m.imageData.indexOf('data:image/') === 0 ? m.imageData : '',
      createdAt: safeStr(m.createdAt) || nowISO(),
      updatedAt: safeStr(m.updatedAt) || nowISO()
    };
  }

  /** 配合履歴1件を正規化 */
  function normalizePairing(p) {
    if (!p || typeof p !== 'object') return null;
    var childName = safeStr((p.child && p.child.name) || p.childName);
    if (!childName) return null;
    function normParent(parent) {
      parent = parent && typeof parent === 'object' ? parent : {};
      return {
        id: safeStr(parent.id),
        name: safeStr(parent.name).slice(0, 30) || '（不明）',
        species: safeStr(parent.species).slice(0, 30),
        sex: ['male', 'female', 'bisexual'].indexOf(parent.sex) !== -1 ? parent.sex : 'male',
        level: parseLevel(parent.level),
        memo: safeStr(parent.memo).slice(0, MONSTER_MEMO_MAX)
      };
    }
    var child = p.child && typeof p.child === 'object' ? p.child : {};
    var childSex = ['male', 'female', 'bisexual'].indexOf(child.sex) !== -1 ? child.sex : 'male';
    return {
      id: safeStr(p.id) || uid('pair'),
      createdAt: safeStr(p.createdAt) || nowISO(),
      father: normParent(p.father),
      mother: normParent(p.mother),
      child: {
        id: safeStr(child.id),
        name: childName.slice(0, 30),
        species: safeStr(child.species).slice(0, 30),
        sex: childSex,
        level: parseLevel(child.level),
        part: safeStr(child.part).slice(0, 20),
        memo: safeStr(child.memo).slice(0, MONSTER_MEMO_MAX)
      }
    };
  }

  /** 保存（容量超過エラーを捕捉） */
  function saveState(showOk) {
    var indicator = $('saveIndicator');
    var indicatorText = $('saveIndicatorText');
    if (indicator) indicator.classList.add('is-saving');
    try {
      var json = JSON.stringify(state);
      localStorage.setItem(STORAGE_KEY, json);
      if (indicator) {
        indicator.classList.remove('is-saving');
        indicator.classList.remove('is-error');
      }
      if (indicatorText) indicatorText.textContent = '自動保存済み';
      updateStorageInfo();
      if (showOk) showToast('保存しました。', 'success');
      return true;
    } catch (e) {
      console.error('保存エラー:', e);
      if (indicator) {
        indicator.classList.remove('is-saving');
        indicator.classList.add('is-error');
      }
      if (indicatorText) indicatorText.textContent = '保存エラー';
      // QuotaExceededError の判定
      var isQuota = false;
      if (e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014)) {
        isQuota = true;
      }
      if (isQuota) {
        showToast('保存容量が上限に達しました。不要なデータや画像を減らすか、JSONを書き出して整理してください。', 'error');
      } else {
        showToast('保存に失敗しました。ブラウザの設定をご確認ください。', 'error');
      }
      return false;
    }
  }

  /** 保存容量の目安を表示 */
  function updateStorageInfo() {
    var el = $('storageInfoText');
    if (!el) return;
    try {
      var json = JSON.stringify(state);
      // localStorageはUTF-16で保持されるため、文字数×2バイトで概算（Base64画像の増加を反映しやすい）
      var bytes = json.length * 2;
      var kb = (bytes / 1024).toFixed(1);
      var mb = (bytes / (1024 * 1024)).toFixed(2);
      var monsterCount = state.monsters.length;
      var memorialCount = state.memorials.length;
      var pairingCount = state.pairings.length;
      var imageCount = state.memorials.filter(function (m) { return !!m.imageData; }).length;
      el.textContent = '名簿 ' + monsterCount + '匹 / 追悼 ' + memorialCount + '件（画像' + imageCount + '件）/ 配合記録 ' + pairingCount + '件 ｜ 保存データ約 ' + kb + ' KB（約 ' + mb + ' MB / 目安5MB）';
    } catch (e) {
      el.textContent = '保存状況を取得できませんでした。';
    }
  }

  // ----------------------------------------------------------
  // 4. データ操作（名簿/追悼/履歴）
  // ----------------------------------------------------------

  /** IDでモンスターを探す */
  function getMonsterById(id) {
    return state.monsters.find(function (m) { return m.id === id; }) || null;
  }

  /** IDで追悼を探す */
  function getMemorialById(id) {
    return state.memorials.find(function (m) { return m.id === id; }) || null;
  }

  /** IDで配合記録を探す */
  function getPairingById(id) {
    return state.pairings.find(function (p) { return p.id === id; }) || null;
  }

  /** 名簿にモンスターを追加 */
  function addMonster(data) {
    var monster = {
      id: uid('mon'),
      name: safeStr(data.name).slice(0, 30),
      species: safeStr(data.species).slice(0, 30),
      sex: data.sex || 'male',
      level: parseLevel(data.level),
      memo: safeStr(data.memo).slice(0, MONSTER_MEMO_MAX),
      rouletteTarget: !!data.rouletteTarget,
      createdAt: nowISO(),
      updatedAt: nowISO()
    };
    state.monsters.push(monster);
    return monster;
  }

  /** 名簿のモンスターを更新 */
  function updateMonster(id, data) {
    var monster = getMonsterById(id);
    if (!monster) return null;
    monster.name = safeStr(data.name).slice(0, 30);
    monster.species = safeStr(data.species).slice(0, 30);
    monster.sex = data.sex || monster.sex;
    monster.level = parseLevel(data.level);
    monster.memo = safeStr(data.memo).slice(0, MONSTER_MEMO_MAX);
    monster.rouletteTarget = !!data.rouletteTarget;
    monster.updatedAt = nowISO();
    return monster;
  }

  /** 名簿からモンスターを削除（配列から取り除く） */
  function removeMonsterById(id) {
    var idx = state.monsters.findIndex(function (m) { return m.id === id; });
    if (idx === -1) return null;
    return state.monsters.splice(idx, 1)[0];
  }

  /** 追悼記録を追加（モンスターから） */
  function addMemorialFromMonster(monster, extra) {
    var memorial = {
      id: uid('mem'),
      originalMonsterId: monster.id,
      name: safeStr(extra.name || monster.name).slice(0, 30),
      species: safeStr(extra.species || monster.species).slice(0, 30),
      sex: extra.sex || monster.sex || 'unknown',
      level: parseLevel(extra.level !== undefined ? extra.level : monster.level),
      part: safeStr(extra.part).slice(0, 20),
      place: safeStr(extra.place).slice(0, 40),
      cause: safeStr(extra.cause).slice(0, 120),
      imageData: extra.imageData || '',
      createdAt: nowISO(),
      updatedAt: nowISO()
    };
    state.memorials.unshift(memorial);
    return memorial;
  }

  /** 追悼記録を更新 */
  function updateMemorial(id, data) {
    var memorial = getMemorialById(id);
    if (!memorial) return null;
    memorial.name = safeStr(data.name).slice(0, 30);
    memorial.species = safeStr(data.species).slice(0, 30);
    memorial.sex = data.sex || memorial.sex;
    memorial.level = parseLevel(data.level);
    memorial.part = safeStr(data.part).slice(0, 20);
    memorial.place = safeStr(data.place).slice(0, 40);
    memorial.cause = safeStr(data.cause).slice(0, 120);
    if (data.imageData !== undefined) memorial.imageData = data.imageData;
    memorial.updatedAt = nowISO();
    return memorial;
  }

  /** 追悼記録を削除 */
  function removeMemorialById(id) {
    var idx = state.memorials.findIndex(function (m) { return m.id === id; });
    if (idx === -1) return null;
    return state.memorials.splice(idx, 1)[0];
  }

  /** 追悼から名簿へ復帰 */
  function restoreMemorialToRoster(memorialId) {
    var memorial = getMemorialById(memorialId);
    if (!memorial) return null;
    var monster = {
      id: uid('mon'),
      name: memorial.name,
      species: memorial.species,
      sex: (memorial.sex === 'male' || memorial.sex === 'female' || memorial.sex === 'bisexual') ? memorial.sex : 'male',
      level: memorial.level,
      memo: safeStr(memorial.cause) ? '追悼から復帰: ' + memorial.cause : '追悼の書から復帰',
      rouletteTarget: false, // 誤爆防止のため復帰時はOFF
      createdAt: nowISO(),
      updatedAt: nowISO()
    };
    state.monsters.push(monster);
    removeMemorialById(memorialId);
    return monster;
  }

  /** 配合記録を追加 */
  function addPairing(father, mother, child) {
    var pairing = {
      id: uid('pair'),
      createdAt: nowISO(),
      father: {
        id: father.id,
        name: father.name,
        species: father.species || '',
        sex: father.sex,
        level: father.level,
        memo: safeStr(father.memo).slice(0, MONSTER_MEMO_MAX)
      },
      mother: {
        id: mother.id,
        name: mother.name,
        species: mother.species || '',
        sex: mother.sex,
        level: mother.level,
        memo: safeStr(mother.memo).slice(0, MONSTER_MEMO_MAX)
      },
      child: {
        id: child.id,
        name: child.name,
        species: child.species || '',
        sex: child.sex,
        level: child.level,
        part: safeStr(child.part).slice(0, 20),
        memo: safeStr(child.memo).slice(0, MONSTER_MEMO_MAX)
      }
    };
    state.pairings.unshift(pairing);
    return pairing;
  }

  /** 配合を取り消す（子を削除し、親を名簿に戻す） */
  function undoPairing(pairingId) {
    var pairing = getPairingById(pairingId);
    if (!pairing) return { ok: false, message: '配合記録が見つかりません。' };

    // 子が名簿にいる場合のみ削除（追悼済みなどの場合は安全のため削除しない）
    var child = pairing.child && pairing.child.id ? getMonsterById(pairing.child.id) : null;
    var childWasRemoved = false;
    if (child) {
      removeMonsterById(child.id);
      childWasRemoved = true;
    } else {
      // IDがない古いデータ等のため、名前+種族+作成直後っぽい一致は行わず安全側に倒す
      // ※子が既にいない場合は親だけ戻す
    }

    // 親を名簿に戻す（同IDが既にいる場合は重複追加しない）
    function restoreParent(parent, roleLabel) {
      if (!parent) return;
      if (parent.id && getMonsterById(parent.id)) return;
      // 同名同条件の完全重複を避けるためID一致だけを見る（IDなし古いデータは戻す）
      var restored = {
        id: parent.id || uid('mon'),
        name: safeStr(parent.name).slice(0, 30) || ('（不明な' + roleLabel + '）'),
        species: safeStr(parent.species).slice(0, 30),
        sex: (parent.sex === 'male' || parent.sex === 'female' || parent.sex === 'bisexual') ? parent.sex : 'male',
        level: parseLevel(parent.level),
        memo: safeStr(parent.memo).slice(0, MONSTER_MEMO_MAX),
        rouletteTarget: false,
        createdAt: nowISO(),
        updatedAt: nowISO()
      };
      // 名前が空なら戻さない
      if (!safeStr(parent.name)) return;
      state.monsters.push(restored);
    }

    restoreParent(pairing.father, '父');
    restoreParent(pairing.mother, '母');

    // 履歴から削除
    var idx = state.pairings.findIndex(function (p) { return p.id === pairingId; });
    if (idx !== -1) state.pairings.splice(idx, 1);

    return {
      ok: true,
      childWasRemoved: childWasRemoved,
      childStillExists: !childWasRemoved && !!(pairing.child && pairing.child.id)
    };
  }

  // ----------------------------------------------------------
  // 5. 画面描画
  // ----------------------------------------------------------

  /** すべての画面を再描画 */
  function renderAll() {
    applyCompactMode();
    renderRoster();
    renderRoulettePools();
    renderRouletteSlots();
    renderMemorials();
    renderHistory();
    updateCounts();
    updateStorageInfo();
    syncFilterUI();
  }

  /** 件数バッジを更新 */
  function updateCounts() {
    setText('count-roster', String(state.monsters.length));
    setText('count-memorial', String(state.memorials.length));
    setText('count-history', String(state.pairings.length));
  }

  /** フィルターUIを状態に同期 */
  function syncFilterUI() {
    var filterSex = $('filterSex');
    var filterTargetOnly = $('filterTargetOnly');
    var memorialSort = $('memorialSort');
    if (filterSex) filterSex.value = state.settings.rosterFilterSex || 'all';
    if (filterTargetOnly) filterTargetOnly.checked = !!state.settings.rosterFilterTargetOnly;
    if (memorialSort) memorialSort.value = state.settings.memorialSort || 'newest';
  }

  /** 名簿一覧を描画 */
  function renderRoster() {
    var list = $('rosterList');
    var empty = $('rosterEmpty');
    var summary = $('rosterSummary');
    if (!list) return;

    var filtered = getFilteredMonsters();
    var total = state.monsters.length;
    var targetCount = state.monsters.filter(function (m) { return m.rouletteTarget; }).length;

    if (summary) {
      summary.textContent = filtered.length + '匹表示 / 全' + total + '匹（ルーレット対象 ' + targetCount + '匹）';
    }

    // コンパクト時のフィルター注記
    var note = $('compactFilterNote');
    if (note) {
      var parts = [];
      if (state.settings.rosterFilterSex && state.settings.rosterFilterSex !== 'all') {
        parts.push('性別: ' + (state.settings.rosterFilterSex === 'male' ? '♂のみ' : state.settings.rosterFilterSex === 'female' ? '♀のみ' : '♂♀のみ'));
      }
      if (state.settings.rosterFilterTargetOnly) parts.push('ルーレット対象のみ');
      note.textContent = parts.length ? '絞り込み中：' + parts.join(' / ') + '（解除は通常表示で操作）' : '';
      note.style.display = parts.length ? '' : 'none';
    }

    list.innerHTML = '';
    if (filtered.length === 0) {
      if (empty) {
        empty.style.display = '';
        // フィルター中で0件の場合はメッセージを変える
        var emptyTitle = empty.querySelector('.empty-title');
        var emptyDesc = empty.querySelector('.empty-desc');
        if (total > 0) {
          if (emptyTitle) emptyTitle.textContent = '条件に合う仲間がいません';
          if (emptyDesc) emptyDesc.textContent = '絞り込み条件を変更すると表示されます。';
        } else {
          if (emptyTitle) emptyTitle.textContent = 'まだ仲間がいません';
          if (emptyDesc) emptyDesc.textContent = '「仲間を登録する」からモンスターを追加してください。';
        }
      }
      return;
    }

    if (empty) empty.style.display = 'none';

    filtered.forEach(function (monster) {
      var card = document.createElement('article');
      card.className = 'monster-card' + (monster.rouletteTarget ? '' : ' is-off');
      card.setAttribute('data-monster-id', monster.id);

      var top = document.createElement('div');
      top.className = 'monster-card-top';

      var nameBlock = document.createElement('div');
      nameBlock.style.minWidth = '0';

      var nameRow = document.createElement('div');
      nameRow.className = 'monster-name-row';

      var sex = document.createElement('span');
      sex.className = 'sex-badge ' + sexBadgeClass(monster.sex);
      sex.textContent = sexLabel(monster.sex);

      var name = document.createElement('h4');
      name.className = 'monster-name';
      name.textContent = monster.name;

      nameRow.appendChild(sex);
      nameRow.appendChild(name);

      var species = document.createElement('p');
      species.className = 'monster-species';
      species.textContent = monster.species || '種族名未設定';

      nameBlock.appendChild(nameRow);
      nameBlock.appendChild(species);

      var targetPill = document.createElement('span');
      targetPill.className = 'target-pill ' + (monster.rouletteTarget ? 'is-on' : 'is-off');
      targetPill.textContent = monster.rouletteTarget ? 'ルーレット対象' : '対象外';

      top.appendChild(nameBlock);
      top.appendChild(targetPill);

      var meta = document.createElement('div');
      meta.className = 'monster-meta';

      var lvItem = document.createElement('span');
      lvItem.className = 'monster-meta-item';
      lvItem.innerHTML = '<span class="monster-meta-label">Lv</span><span>' + escapeHTML(monster.level !== null && monster.level !== undefined ? String(monster.level) : '-') + '</span>';

      var sexItem = document.createElement('span');
      sexItem.className = 'monster-meta-item';
      sexItem.innerHTML = '<span class="monster-meta-label">性別</span><span>' + escapeHTML(sexText(monster.sex)) + '</span>';

      meta.appendChild(lvItem);
      meta.appendChild(sexItem);

      card.appendChild(top);
      card.appendChild(meta);

      if (monster.memo) {
        var memo = document.createElement('p');
        memo.className = 'monster-memo';
        memo.textContent = monster.memo;
        card.appendChild(memo);
      }

      var actions = document.createElement('div');
      actions.className = 'monster-card-actions';

      actions.appendChild(makeActionButton(
        monster.rouletteTarget ? '対象OFF' : '対象ON',
        'btn btn-small ' + (monster.rouletteTarget ? 'btn-ghost' : 'btn-secondary'),
        function () { toggleMonsterTarget(monster.id); }
      ));
      actions.appendChild(makeActionButton('編集', 'btn btn-small btn-secondary', function () {
        startEditMonster(monster.id);
      }));
      actions.appendChild(makeActionButton('お別れ', 'btn btn-small btn-danger', function () {
        openMemorialModalForMonster(monster.id);
      }));

      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  /** 名簿の絞り込み結果を返す */
  function getFilteredMonsters() {
    var sex = state.settings.rosterFilterSex || 'all';
    var targetOnly = !!state.settings.rosterFilterTargetOnly;
    return state.monsters.filter(function (m) {
      if (sex !== 'all' && m.sex !== sex) return false;
      if (targetOnly && !m.rouletteTarget) return false;
      return true;
    });
  }

  /** ボタン要素を作る */
  function makeActionButton(label, className, onClick) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  /** ルーレット候補プールを描画 */
  function renderRoulettePools() {
    var malePool = getMalePool();
    var femalePool = getFemalePool();

    setText('malePoolCount', malePool.length + '匹');
    setText('femalePoolCount', femalePool.length + '匹');

    renderPoolList('malePoolList', malePool);
    renderPoolList('femalePoolList', femalePool);
  }

  function renderPoolList(elementId, monsters) {
    var el = $(elementId);
    if (!el) return;
    el.innerHTML = '';
    if (monsters.length === 0) {
      var li = document.createElement('li');
      li.className = 'pool-empty';
      li.textContent = '候補がいません';
      el.appendChild(li);
      return;
    }
    monsters.forEach(function (m) {
      var li = document.createElement('li');
      li.className = 'pool-chip';

      var name = document.createElement('span');
      name.className = 'pool-chip-name';
      name.textContent = m.name;

      var lv = document.createElement('span');
      lv.className = 'pool-chip-lv';
      lv.textContent = (m.species ? m.species + ' ' : '') + 'Lv' + (m.level !== null && m.level !== undefined ? m.level : '-');

      li.appendChild(name);
      li.appendChild(lv);
      el.appendChild(li);
    });
  }

  /** 現在の選択をスロットに反映 */
  function renderRouletteSlots() {
    var male = currentPair.maleId ? getMonsterById(currentPair.maleId) : null;
    var female = currentPair.femaleId ? getMonsterById(currentPair.femaleId) : null;

    // 存在しない/条件外になっていたら選択解除
    if (currentPair.maleId && !male) currentPair.maleId = null;
    if (currentPair.femaleId && !female) currentPair.femaleId = null;
    // 対象外になった場合も解除
    if (male && !isMaleCandidate(male)) { currentPair.maleId = null; male = null; }
    if (female && !isFemaleCandidate(female)) { currentPair.femaleId = null; female = null; }
    // 同一IDの不正状態を解除
    if (currentPair.maleId && currentPair.maleId === currentPair.femaleId) {
      currentPair.femaleId = null;
      female = null;
    }

    setText('slotMaleName', male ? male.name : '？？？');
    setText('slotMaleDetail', male ? monsterDetailText(male) : '候補から抽選されます');
    setText('slotFemaleName', female ? female.name : '？？？');
    setText('slotFemaleDetail', female ? monsterDetailText(female) : '候補から抽選されます');

    updatePairResultDisplay();
    updateRouletteButtons();
  }

  /** ペア表示と確定ボタン状態を更新 */
  function updatePairResultDisplay() {
    var male = currentPair.maleId ? getMonsterById(currentPair.maleId) : null;
    var female = currentPair.femaleId ? getMonsterById(currentPair.femaleId) : null;
    var textEl = $('pairResultText');
    var btn = $('confirmPairBtn');

    var valid = !!(male && female && male.id !== female.id);
    if (textEl) {
      if (valid) {
        textEl.textContent = '♂ ' + male.name + '（' + (male.species || '種族未設定') + '） × ♀ ' + female.name + '（' + (female.species || '種族未設定') + '）';
      } else {
        textEl.textContent = 'まだ抽選されていません';
      }
    }
    if (btn) btn.disabled = !valid || spinState.running;
  }

  /** ルーレット関連ボタンの状態更新 */
  function updateRouletteButtons() {
    var running = spinState.running;
    var malePool = getMalePool();
    var femalePool = getFemalePool();
    var pairCount = getValidPairs().length;

    var spinBoth = $('spinBothBtn');
    var rerollMale = $('rerollMaleBtn');
    var rerollFemale = $('rerollFemaleBtn');
    var skipBtn = $('skipRouletteBtn');

    if (spinBoth) spinBoth.disabled = running || pairCount === 0;
    if (rerollMale) {
      // もう片方が選ばれているなら、その相手と組める候補があるかで判定
      var maleOptions = getMaleCandidatesExcluding(currentPair.femaleId);
      rerollMale.disabled = running || maleOptions.length === 0;
    }
    if (rerollFemale) {
      var femaleOptions = getFemaleCandidatesExcluding(currentPair.maleId);
      rerollFemale.disabled = running || femaleOptions.length === 0;
    }
    if (skipBtn) skipBtn.style.display = running ? '' : 'none';

    // 確定ボタンはupdatePairResultDisplayでも制御
    var confirmBtn = $('confirmPairBtn');
    if (confirmBtn && running) confirmBtn.disabled = true;
  }

  /** 追悼一覧を描画 */
  function renderMemorials() {
    var list = $('memorialList');
    var empty = $('memorialEmpty');
    var summary = $('memorialSummary');
    if (!list) return;

    var items = getSortedMemorials();
    if (summary) summary.textContent = items.length + '件';

    list.innerHTML = '';
    if (items.length === 0) {
      if (empty) empty.style.display = '';
      return;
    }
    if (empty) empty.style.display = 'none';

    items.forEach(function (memorial) {
      list.appendChild(buildMemorialCard(memorial));
    });
  }

  /** 追悼カード要素を組み立てる */
  function buildMemorialCard(memorial) {
    var card = document.createElement('article');
    card.className = 'memorial-card';

    var inner = document.createElement('div');
    inner.className = 'memorial-card-inner';

    // ヘッダー
    var header = document.createElement('div');
    header.className = 'memorial-card-header';

    var ribbon = document.createElement('p');
    ribbon.className = 'memorial-ribbon';
    ribbon.textContent = '― 追悼の書 ―';

    var name = document.createElement('h4');
    name.className = 'memorial-name';
    name.textContent = memorial.name;

    var speciesLine = document.createElement('p');
    speciesLine.className = 'memorial-species-line';

    var sexBadge = document.createElement('span');
    sexBadge.className = 'sex-badge ' + sexBadgeClass(memorial.sex);
    sexBadge.textContent = sexLabel(memorial.sex);

    var speciesText = document.createElement('span');
    speciesText.textContent = memorial.species || '種族名未設定';

    speciesLine.appendChild(sexBadge);
    speciesLine.appendChild(speciesText);
    header.appendChild(ribbon);
    header.appendChild(name);
    header.appendChild(speciesLine);
    inner.appendChild(header);

    // 写真
    var photoWrap = document.createElement('div');
    photoWrap.className = 'memorial-photo-wrap';
    if (memorial.imageData) {
      var img = document.createElement('img');
      img.className = 'memorial-photo';
      img.src = memorial.imageData;
      img.alt = memorial.name + 'の思い出の画像';
      img.loading = 'lazy';
      photoWrap.appendChild(img);
    } else {
      var ph = document.createElement('div');
      ph.className = 'memorial-photo-placeholder';
      ph.innerHTML = '<span class="memorial-photo-placeholder-icon" aria-hidden="true">🌙</span><span>思い出の写真なし</span>';
      photoWrap.appendChild(ph);
    }
    inner.appendChild(photoWrap);

    // 詳細
    var dl = document.createElement('dl');
    dl.className = 'memorial-details';
    appendDetail(dl, '享年', memorial.level !== null && memorial.level !== undefined ? 'Lv ' + memorial.level : '記録なし');
    appendDetail(dl, 'パート', memorial.part || '記録なし');
    appendDetail(dl, '倒れた場所', memorial.place || '記録なし');
    inner.appendChild(dl);

    // メッセージ
    var message = document.createElement('p');
    message.className = 'memorial-message';
    message.textContent = memorial.cause || '（最期の言葉は記録されていません）';
    inner.appendChild(message);

    // フッター
    var footer = document.createElement('div');
    footer.className = 'memorial-card-footer';

    var recorded = document.createElement('p');
    recorded.className = 'memorial-recorded';
    recorded.textContent = '記録日：' + formatDate(memorial.createdAt);

    var actions = document.createElement('div');
    actions.className = 'memorial-actions';
    actions.appendChild(makeActionButton('編集', 'btn btn-small btn-secondary', function () {
      openMemorialModalForEdit(memorial.id);
    }));
    actions.appendChild(makeActionButton('名簿に戻す', 'btn btn-small btn-ghost', function () {
      confirmRestoreMemorial(memorial.id);
    }));

    footer.appendChild(recorded);
    footer.appendChild(actions);
    inner.appendChild(footer);

    card.appendChild(inner);
    return card;
  }

  function appendDetail(dl, label, value) {
    var dt = document.createElement('dt');
    dt.textContent = label;
    var dd = document.createElement('dd');
    dd.textContent = value;
    dl.appendChild(dt);
    dl.appendChild(dd);
  }

  /** 追悼の並び順を適用 */
  function getSortedMemorials() {
    var items = state.memorials.slice();
    var sort = state.settings.memorialSort || 'newest';
    if (sort === 'oldest') {
      items.sort(function (a, b) { return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(); });
    } else if (sort === 'part') {
      items.sort(function (a, b) {
        return comparePart(a.part, b.part) || (new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      });
    } else {
      items.sort(function (a, b) { return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(); });
    }
    return items;
  }

  /** パート番号のゆるい比較（#1, #2, パート1 などを考慮） */
  function comparePart(a, b) {
    var na = extractNumber(a);
    var nb = extractNumber(b);
    if (na !== null && nb !== null) return na - nb;
    if (na !== null) return -1;
    if (nb !== null) return 1;
    return safeStr(a).localeCompare(safeStr(b), 'ja');
  }

  function extractNumber(str) {
    var m = safeStr(str).match(/(\d+)/);
    return m ? parseInt(m[1], 10) : null;
  }

  /** 配合履歴を描画 */
  function renderHistory() {
    var list = $('historyList');
    var empty = $('historyEmpty');
    var summary = $('historySummary');
    if (!list) return;

    var items = state.pairings.slice();
    if (summary) summary.textContent = items.length + '件';

    list.innerHTML = '';
    if (items.length === 0) {
      if (empty) empty.style.display = '';
      return;
    }
    if (empty) empty.style.display = 'none';

    items.forEach(function (pairing) {
      list.appendChild(buildHistoryItem(pairing));
    });
  }

  /** 配合履歴1件の要素を作る */
  function buildHistoryItem(pairing) {
    var item = document.createElement('article');
    item.className = 'history-item';

    var main = document.createElement('div');
    main.className = 'history-main';

    var date = document.createElement('p');
    date.className = 'history-date';
    date.textContent = formatDateTime(pairing.createdAt);

    var flow = document.createElement('div');
    flow.className = 'history-flow';

    // 父
    flow.appendChild(buildHistoryParent(pairing.father, 'male'));

    var x = document.createElement('span');
    x.className = 'history-x';
    x.textContent = '×';
    flow.appendChild(x);

    // 母
    flow.appendChild(buildHistoryParent(pairing.mother, 'female'));

    var arrow = document.createElement('span');
    arrow.className = 'history-arrow';
    arrow.textContent = '→';
    flow.appendChild(arrow);

    // 子
    var childWrap = document.createElement('span');
    childWrap.className = 'history-child';

    var childSex = document.createElement('span');
    childSex.className = 'sex-badge ' + sexBadgeClass(pairing.child.sex);
    childSex.textContent = sexLabel(pairing.child.sex);

    var childName = document.createElement('span');
    childName.className = 'history-name';
    childName.textContent = pairing.child.name;

    var childSpecies = document.createElement('span');
    childSpecies.className = 'history-species';
    childSpecies.textContent = pairing.child.species ? '（' + pairing.child.species + '）' : '';

    childWrap.appendChild(childSex);
    childWrap.appendChild(childName);
    childWrap.appendChild(childSpecies);
    flow.appendChild(childWrap);

    main.appendChild(date);
    main.appendChild(flow);

    // メタ情報
    var meta = document.createElement('div');
    meta.className = 'history-meta';
    var metaParts = [];
    if (pairing.child.level !== null && pairing.child.level !== undefined) metaParts.push('子Lv: ' + pairing.child.level);
    if (pairing.child.part) metaParts.push('パート: ' + pairing.child.part);
    // 子が今名簿にいるか
    var childExists = pairing.child && pairing.child.id && getMonsterById(pairing.child.id);
    metaParts.push(childExists ? '子：名簿にいます' : '子：名簿にいません（配合済み/お別れ/削除済み）');
    meta.textContent = metaParts.join(' / ');
    main.appendChild(meta);

    var actions = document.createElement('div');
    actions.className = 'history-actions';
    actions.appendChild(makeActionButton('配合を取り消す', 'btn btn-small btn-danger', function () {
      confirmUndoPairing(pairing.id);
    }));

    item.appendChild(main);
    item.appendChild(actions);
    return item;
  }

  function buildHistoryParent(parent, fallbackSex) {
    var wrap = document.createElement('span');
    wrap.className = 'history-parent';

    var sex = document.createElement('span');
    var sexVal = (parent && parent.sex) ? parent.sex : fallbackSex;
    sex.className = 'sex-badge ' + sexBadgeClass(sexVal);
    sex.textContent = sexLabel(sexVal);

    var name = document.createElement('span');
    name.className = 'history-name';
    name.textContent = (parent && parent.name) ? parent.name : '（不明）';

    var species = document.createElement('span');
    species.className = 'history-species';
    if (parent && parent.species) species.textContent = '（' + parent.species + '）';

    wrap.appendChild(sex);
    wrap.appendChild(name);
    if (parent && parent.species) wrap.appendChild(species);
    return wrap;
  }

  // ----------------------------------------------------------
  // 6. ルーレット（候補抽出・抽選・演出）
  // ----------------------------------------------------------

  /** ♂枠候補（♂ or ♂♀ かつルーレット対象ON） */
  function getMalePool() {
    return state.monsters.filter(isMaleCandidate);
  }
  function isMaleCandidate(m) {
    return !!m && m.rouletteTarget === true && (m.sex === 'male' || m.sex === 'bisexual');
  }

  /** ♀枠候補（♀ or ♂♀ かつルーレット対象ON） */
  function getFemalePool() {
    return state.monsters.filter(isFemaleCandidate);
  }
  function isFemaleCandidate(m) {
    return !!m && m.rouletteTarget === true && (m.sex === 'female' || m.sex === 'bisexual');
  }

  /**
   * 有効なペアをすべて列挙する（同一IDの重複は除外）
   * これにより「先に♂を選ぶ」偏りをなくす。
   */
  function getValidPairs() {
    var males = getMalePool();
    var females = getFemalePool();
    var pairs = [];
    males.forEach(function (m) {
      females.forEach(function (f) {
        if (m.id !== f.id) {
          pairs.push({ maleId: m.id, femaleId: f.id });
        }
      });
    });
    return pairs;
  }

  /** ♂再抽選用：指定した♀IDと組める♂候補 */
  function getMaleCandidatesExcluding(excludeFemaleId) {
    return getMalePool().filter(function (m) {
      return !excludeFemaleId || m.id !== excludeFemaleId;
    });
  }

  /** ♀再抽選用：指定した♂IDと組める♀候補 */
  function getFemaleCandidatesExcluding(excludeMaleId) {
    return getFemalePool().filter(function (m) {
      return !excludeMaleId || m.id !== excludeMaleId;
    });
  }

  /** ルーレット状態メッセージを表示 */
  function setRouletteStatus(message, type) {
    var el = $('rouletteStatus');
    if (!el) return;
    el.textContent = message;
    el.classList.remove('is-error', 'is-success');
    if (type === 'error') el.classList.add('is-error');
    if (type === 'success') el.classList.add('is-success');
  }

  /** 抽選中の見た目を切り替え */
  function setSpinningUI(isSpinning) {
    var maleSlot = $('slotMale');
    var femaleSlot = $('slotFemale');
    if (maleSlot) maleSlot.classList.toggle('is-spinning', !!isSpinning);
    if (femaleSlot) femaleSlot.classList.toggle('is-spinning', !!isSpinning);
  }

  /** 演出タイマーをすべてクリア */
  function clearSpinTimers() {
    spinState.timers.forEach(function (t) { clearInterval(t); clearTimeout(t); });
    spinState.timers = [];
  }

  /** 演出を停止（スキップ/中断） */
  function stopSpin() {
    spinState.token += 1;
    clearSpinTimers();
    spinState.running = false;
    pendingSpinResult = null;
    setSpinningUI(false);
    updateRouletteButtons();
  }

  /**
   * ルーレット演出を実行する共通関数
   * options: { mode: 'both'|'male'|'female', finalMaleId, finalFemaleId, malePoolForAnim, femalePoolForAnim }
   */
  function runSpin(options) {
    if (spinState.running) return;
    var token = ++spinState.token;
    spinState.running = true;
    clearSpinTimers();
    setSpinningUI(true);
    updateRouletteButtons();

    var mode = options.mode;
    var finalMaleId = options.finalMaleId;
    var finalFemaleId = options.finalFemaleId;
    var maleAnimPool = options.malePoolForAnim || [];
    var femaleAnimPool = options.femalePoolForAnim || [];

    // スキップ用に最終結果を保持
    pendingSpinResult = {
      token: token,
      finalMaleId: finalMaleId,
      finalFemaleId: finalFemaleId,
      mode: mode
    };

    // アニメーション中の仮表示
    var startedAt = Date.now();

    function tick() {
      if (token !== spinState.token) return;
      var elapsed = Date.now() - startedAt;
      var done = elapsed >= SPIN_DURATION;

      if (mode === 'both' || mode === 'male') {
        var m = done ? getMonsterById(finalMaleId) : pickRandom(maleAnimPool);
        if (m) {
          setText('slotMaleName', m.name);
          setText('slotMaleDetail', monsterDetailText(m));
        }
      }
      if (mode === 'both' || mode === 'female') {
        var f = done ? getMonsterById(finalFemaleId) : pickRandom(femaleAnimPool);
        if (f) {
          setText('slotFemaleName', f.name);
          setText('slotFemaleDetail', monsterDetailText(f));
        }
      }

      if (done) {
        finishSpin(token, finalMaleId, finalFemaleId, mode);
      }
    }

    // 即時1回表示してからinterval
    tick();
    var interval = setInterval(tick, SPIN_INTERVAL);
    spinState.timers.push(interval);

    // 保険の終了タイマー
    var endTimer = setTimeout(function () {
      if (token !== spinState.token) return;
      finishSpin(token, finalMaleId, finalFemaleId, mode);
    }, SPIN_DURATION + 30);
    spinState.timers.push(endTimer);
  }

  /** 演出完了処理 */
  function finishSpin(token, finalMaleId, finalFemaleId, mode) {
    if (token !== spinState.token) return;
    clearSpinTimers();
    spinState.running = false;
    setSpinningUI(false);
    pendingSpinResult = null;

    if (mode === 'both' || mode === 'male') {
      currentPair.maleId = finalMaleId;
    }
    if (mode === 'both' || mode === 'female') {
      currentPair.femaleId = finalFemaleId;
    }

    // 念のため同一IDチェック
    if (currentPair.maleId && currentPair.maleId === currentPair.femaleId) {
      // 起こりえないが安全側で解除
      if (mode === 'male') currentPair.maleId = null;
      else currentPair.femaleId = null;
      setRouletteStatus('同じモンスターが両枠に重なったため、もう一度抽選してください。', 'error');
      renderRouletteSlots();
      return;
    }

    renderRouletteSlots();

    var male = getMonsterById(currentPair.maleId);
    var female = getMonsterById(currentPair.femaleId);
    if (male && female) {
      setRouletteStatus('運命の配合ペアが決まりました！', 'success');
    } else {
      setRouletteStatus('片方の枠が未選択です。もう一度抽選してください。', 'error');
    }
  }

  /** ♂♀同時抽選 */
  function spinBoth() {
    if (spinState.running) return;
    var pairs = getValidPairs();
    if (pairs.length === 0) {
      renderRouletteSlots();
      setRouletteStatus(getNoPairMessage(), 'error');
      showToast('配合できる組み合わせがありません。', 'error');
      return;
    }
    var chosen = pickRandom(pairs);
    var malePool = getMalePool();
    var femalePool = getFemalePool();
    setRouletteStatus('抽選中...', '');
    runSpin({
      mode: 'both',
      finalMaleId: chosen.maleId,
      finalFemaleId: chosen.femaleId,
      malePoolForAnim: malePool,
      femalePoolForAnim: femalePool
    });
  }

  /** ♂だけ再抽選（現在の♀を維持） */
  function rerollMale() {
    if (spinState.running) return;
    var femaleId = currentPair.femaleId;
    var female = femaleId ? getMonsterById(femaleId) : null;
    if (!female) {
      // ♀が未選択なら、♂枠だけ単体で抽選する
      var allMales = getMalePool();
      if (allMales.length === 0) {
        setRouletteStatus('♂枠の候補がいません。名簿で♂または♂♀をルーレット対象ONにしてください。', 'error');
        return;
      }
      var chosenM = pickRandom(allMales);
      setRouletteStatus('♂枠を単体で抽選中...', '');
      runSpin({
        mode: 'male',
        finalMaleId: chosenM.id,
        finalFemaleId: null,
        malePoolForAnim: allMales,
        femalePoolForAnim: getFemalePool()
      });
      return;
    }

    var candidates = getMaleCandidatesExcluding(female.id);
    if (candidates.length === 0) {
      setRouletteStatus('♀枠と組める♂候補がいません（同一モンスターの重複を除外しています）。', 'error');
      return;
    }
    var chosen = pickRandom(candidates);
    setRouletteStatus('♂枠を再抽選中...', '');
    runSpin({
      mode: 'male',
      finalMaleId: chosen.id,
      finalFemaleId: female.id,
      malePoolForAnim: candidates,
      femalePoolForAnim: getFemalePool()
    });
  }

  /** ♀だけ再抽選（現在の♂を維持） */
  function rerollFemale() {
    if (spinState.running) return;
    var maleId = currentPair.maleId;
    var male = maleId ? getMonsterById(maleId) : null;
    if (!male) {
      // ♂が未選択なら、♀枠だけ単体で抽選する
      var allFemales = getFemalePool();
      if (allFemales.length === 0) {
        setRouletteStatus('♀枠の候補がいません。名簿で♀または♂♀をルーレット対象ONにしてください。', 'error');
        return;
      }
      var chosenF = pickRandom(allFemales);
      setRouletteStatus('♀枠を単体で抽選中...', '');
      runSpin({
        mode: 'female',
        finalMaleId: null,
        finalFemaleId: chosenF.id,
        malePoolForAnim: getMalePool(),
        femalePoolForAnim: allFemales
      });
      return;
    }

    var candidates = getFemaleCandidatesExcluding(male.id);
    if (candidates.length === 0) {
      setRouletteStatus('♂枠と組める♀候補がいません（同一モンスターの重複を除外しています）。', 'error');
      return;
    }
    var chosen = pickRandom(candidates);
    setRouletteStatus('♀枠を再抽選中...', '');
    runSpin({
      mode: 'female',
      finalMaleId: male.id,
      finalFemaleId: chosen.id,
      malePoolForAnim: getMalePool(),
      femalePoolForAnim: candidates
    });
  }

  /** ペアが作れない理由のメッセージ */
  function getNoPairMessage() {
    var males = getMalePool();
    var females = getFemalePool();
    var total = state.monsters.length;
    var targetCount = state.monsters.filter(function (m) { return m.rouletteTarget; }).length;

    if (total === 0) return '名簿にモンスターがいません。まずは仲間を登録してください。';
    if (targetCount === 0) return 'ルーレット対象がONのモンスターがいません。名簿で対象をONにしてください。';
    if (males.length === 0 && females.length === 0) return '♂枠・♀枠の候補がいません。性別とルーレット対象を確認してください。';
    if (males.length === 0) return '♂枠の候補がいません（♂または♂♀で対象ONの仲間が必要です）。';
    if (females.length === 0) return '♀枠の候補がいません（♀または♂♀で対象ONの仲間が必要です）。';

    // 両方いるがペアがない＝同一個体しかいないケース
    if (males.length === 1 && females.length === 1 && males[0].id === females[0].id) {
      return '候補が1匹の♂♀のみのため、同じ個体同士を配合させることはできません。別の候補を追加してください。';
    }
    return '有効な配合ペアがありません。候補の性別やルーレット対象を確認してください。';
  }

  /** スキップ（即時確定） */
  function skipSpin() {
    if (!spinState.running) return;
    if (pendingSpinResult) {
      finishSpin(pendingSpinResult.token, pendingSpinResult.finalMaleId, pendingSpinResult.finalFemaleId, pendingSpinResult.mode);
    } else {
      stopSpin();
    }
  }

  // スキップ用に最後の演出情報を保持
  var pendingSpinResult = null;

  // ----------------------------------------------------------
  // 7. モーダル / トースト / 画面操作
  // ----------------------------------------------------------

  /** タブを切り替える */
  function switchTab(tabName) {
    var buttons = document.querySelectorAll('.tab-btn[data-tab]');
    var panels = document.querySelectorAll('.tab-panel[data-tab-panel]');

    buttons.forEach(function (btn) {
      var active = btn.getAttribute('data-tab') === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    panels.forEach(function (panel) {
      var active = panel.getAttribute('data-tab-panel') === tabName;
      panel.classList.toggle('is-active', active);
    });
  }

  /** モーダルを開く */
  function openModal(modalId) {
    var modal = $(modalId);
    if (!modal) return;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  /** モーダルを閉じる */
  function closeModal(modalId) {
    var modal = $(modalId);
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    // 他に開いているモーダルがなければスクロール復帰
    var anyOpen = document.querySelectorAll('.modal-overlay.is-open').length > 0;
    if (!anyOpen) document.body.style.overflow = '';
  }

  /** 汎用確認モーダル（Promiseで結果を返す） */
  function showConfirm(options) {
    var title = options.title || '確認';
    var message = options.message || '';
    var okLabel = options.okLabel || 'OK';
    var cancelLabel = options.cancelLabel || 'キャンセル';
    var danger = options.danger !== false; // デフォルトは危険系ボタン

    setText('confirmModalTitle', title);
    setText('confirmModalMessage', message);

    var okBtn = $('confirmModalOkBtn');
    var cancelBtn = $('confirmModalCancelBtn');
    if (okBtn) {
      okBtn.textContent = okLabel;
      okBtn.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
    }
    if (cancelBtn) cancelBtn.textContent = cancelLabel;

    openModal('confirmModal');

    return new Promise(function (resolve) {
      confirmResolver = resolve;
    });
  }

  /** 確認モーダルを閉じて結果を返す */
  function resolveConfirm(result) {
    closeModal('confirmModal');
    if (confirmResolver) {
      confirmResolver(result);
      confirmResolver = null;
    }
  }

  // ----------------------------------------------------------
  // 名簿フォーム
  // ----------------------------------------------------------

  /** フォームをリセット（新規登録モードへ） */
  function resetMonsterForm() {
    var form = $('monsterForm');
    if (form) form.reset();
    $('monsterId').value = '';
    $('monsterRouletteTarget').checked = true;
    updateRouletteTargetToggleText();
    var submitBtn = $('monsterSubmitBtn');
    if (submitBtn) submitBtn.innerHTML = '<span aria-hidden="true">＋</span> 名簿に登録する';
    $('monsterCancelBtn').style.display = 'none';
    var delBtn = $('monsterDeleteBtn');
    if (delBtn) delBtn.style.display = 'none';
    setText('rosterFormTitle', '仲間を登録する');
    showFormFeedback('monsterFormFeedback', '');
  }

  /** 編集モードにする */
  function startEditMonster(id) {
    var monster = getMonsterById(id);
    if (!monster) return;
    $('monsterId').value = monster.id;
    $('monsterName').value = monster.name;
    $('monsterSpecies').value = monster.species || '';
    $('monsterSex').value = monster.sex;
    $('monsterLevel').value = monster.level !== null && monster.level !== undefined ? monster.level : '';
    $('monsterMemo').value = monster.memo || '';
    $('monsterRouletteTarget').checked = !!monster.rouletteTarget;
    updateRouletteTargetToggleText();
    setText('rosterFormTitle', '仲間を編集する');
    var submitBtn = $('monsterSubmitBtn');
    if (submitBtn) submitBtn.innerHTML = '<span aria-hidden="true">✎</span> 変更を保存する';
    $('monsterCancelBtn').style.display = '';
    var delBtn = $('monsterDeleteBtn');
    if (delBtn) delBtn.style.display = '';
    showFormFeedback('monsterFormFeedback', '');

    // フォーム位置へスクロール
    var card = $('rosterFormCard');
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    // コンパクトモード中はフォームが隠れているので解除してあげる
    if (state.settings.compactMode) {
      // 編集したい場合はコンパクト解除が必要
      showToast('編集するには録画用コンパクト表示をOFFにしてください。', 'info');
    }
  }

  /** フォーム送信（追加 or 更新） */
  function handleMonsterFormSubmit(e) {
    e.preventDefault();
    showFormFeedback('monsterFormFeedback', '');

    var id = safeStr($('monsterId').value);
    var name = safeStr($('monsterName').value);
    var species = safeStr($('monsterSpecies').value);
    var sex = $('monsterSex').value;
    var level = $('monsterLevel').value;
    var memo = safeStr($('monsterMemo').value);
    var rouletteTarget = $('monsterRouletteTarget').checked;

    if (!name) {
      showFormFeedback('monsterFormFeedback', '名前は必須です。');
      $('monsterName').focus();
      return;
    }
    if (['male', 'female', 'bisexual'].indexOf(sex) === -1) {
      showFormFeedback('monsterFormFeedback', '性別の値が不正です。');
      return;
    }

    var data = { name: name, species: species, sex: sex, level: level, memo: memo, rouletteTarget: rouletteTarget };

    if (id) {
      var existing = getMonsterById(id);
      var backup = existing ? JSON.parse(JSON.stringify(existing)) : null;
      var updated = updateMonster(id, data);
      if (!updated) {
        showFormFeedback('monsterFormFeedback', '編集対象のモンスターが見つかりませんでした。');
        return;
      }
      if (!saveState()) {
        if (backup) {
          var idx = state.monsters.findIndex(function (m) { return m.id === id; });
          if (idx !== -1) state.monsters[idx] = backup;
        }
        renderAll();
        return;
      }
      renderAll();
      resetMonsterForm();
      showToast('「' + updated.name + '」を更新しました。', 'success');
    } else {
      var created = addMonster(data);
      if (!saveState()) {
        removeMonsterById(created.id);
        renderAll();
        return;
      }
      renderAll();
      resetMonsterForm();
      showToast('「' + created.name + '」を名簿に登録しました。', 'success');
    }
  }

  /** ルーレット対象トグルの文言更新 */
  function updateRouletteTargetToggleText() {
    var checkbox = $('monsterRouletteTarget');
    var text = $('monsterRouletteTargetText');
    if (!checkbox || !text) return;
    text.textContent = checkbox.checked ? 'ON（抽選に入れる）' : 'OFF（抽選から除外）';
  }

  /** 編集中モンスターを削除（誤登録・サンプル重複の整理用） */
  function confirmDeleteMonsterFromForm() {
    var id = safeStr($('monsterId').value);
    var monster = id ? getMonsterById(id) : null;
    if (!monster) return;
    showConfirm({
      title: 'この記録を削除',
      message: '「' + monster.name + '」を名簿から削除しますか？\n\nこの操作は取り消せません（追悼の書には残りません）。\n誤登録やサンプル重複の整理用です。',
      okLabel: '削除する',
      cancelLabel: 'キャンセル',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      var backup = JSON.parse(JSON.stringify(monster));
      removeMonsterById(monster.id);
      if (currentPair.maleId === monster.id) currentPair.maleId = null;
      if (currentPair.femaleId === monster.id) currentPair.femaleId = null;
      if (!saveState()) {
        state.monsters.push(backup);
        renderAll();
        return;
      }
      resetMonsterForm();
      renderAll();
      showToast('「' + backup.name + '」を削除しました。', 'success');
    });
  }

  /** 一覧から対象ON/OFFを切り替え */
  function toggleMonsterTarget(id) {
    if (spinState.running) {
      showToast('ルーレット演出中は変更できません。', 'info');
      return;
    }
    var monster = getMonsterById(id);
    if (!monster) return;
    var prev = monster.rouletteTarget;
    monster.rouletteTarget = !monster.rouletteTarget;
    monster.updatedAt = nowISO();
    if (!saveState()) {
      monster.rouletteTarget = prev; // 保存失敗時は戻す
      renderAll();
      return;
    }
    renderAll();
    // もし選択中の個体が対象外になったら表示が更新される（renderRouletteSlotsで外れる）
  }

  // ----------------------------------------------------------
  // 追悼モーダル
  // ----------------------------------------------------------

  /** 名簿から「お別れ」→ 追悼モーダルを開く */
  function openMemorialModalForMonster(monsterId) {
    var monster = getMonsterById(monsterId);
    if (!monster) return;

    $('memorialModalTitle').textContent = '🕯️ 追悼の書に記録する';
    $('memorialId').value = '';
    $('memorialSourceMonsterId').value = monster.id;
    $('memorialName').value = monster.name || '';
    $('memorialSpecies').value = monster.species || '';
    $('memorialSex').value = monster.sex || 'unknown';
    $('memorialLevel').value = monster.level !== null && monster.level !== undefined ? monster.level : '';
    $('memorialPart').value = '';
    $('memorialPlace').value = '';
    $('memorialCause').value = '';
    pendingMemorialImage = null;
    applyMemorialImagePreview('');
    $('memorialImageInput').value = '';
    showFormFeedback('memorialFormFeedback', '');
    $('memorialSubmitBtn').innerHTML = '<span aria-hidden="true">🕯️</span> 追悼の書に記録する';
    var delBtn = $('memorialDeleteBtn');
    if (delBtn) delBtn.style.display = 'none';
    $('memorialModalIntro').innerHTML = '<p>「' + escapeHTML(monster.name) + '」を追悼の書へ移します。よろしければ最期の記録を残してください。</p>';

    openModal('memorialModal');
  }

  /** 追悼カードの編集モーダルを開く */
  function openMemorialModalForEdit(memorialId) {
    var memorial = getMemorialById(memorialId);
    if (!memorial) return;

    $('memorialModalTitle').textContent = '🕯️ 追悼カードを編集する';
    $('memorialId').value = memorial.id;
    $('memorialSourceMonsterId').value = '';
    $('memorialName').value = memorial.name || '';
    $('memorialSpecies').value = memorial.species || '';
    $('memorialSex').value = memorial.sex || 'unknown';
    $('memorialLevel').value = memorial.level !== null && memorial.level !== undefined ? memorial.level : '';
    $('memorialPart').value = memorial.part || '';
    $('memorialPlace').value = memorial.place || '';
    $('memorialCause').value = memorial.cause || '';
    pendingMemorialImage = memorial.imageData || '';
    applyMemorialImagePreview(pendingMemorialImage);
    $('memorialImageInput').value = '';
    showFormFeedback('memorialFormFeedback', '');
    $('memorialSubmitBtn').innerHTML = '<span aria-hidden="true">💾</span> 変更を保存する';
    var delBtn = $('memorialDeleteBtn');
    if (delBtn) delBtn.style.display = '';
    $('memorialModalIntro').innerHTML = '<p>追悼カードの内容を編集できます。</p>';

    openModal('memorialModal');
  }

  /** 追悼画像プレビューを反映 */
  function applyMemorialImagePreview(dataUrl) {
    var img = $('memorialImagePreview');
    var placeholder = $('memorialImagePlaceholder');
    if (!img || !placeholder) return;
    if (dataUrl) {
      img.src = dataUrl;
      img.style.display = '';
      placeholder.style.display = 'none';
    } else {
      img.removeAttribute('src');
      img.style.display = 'none';
      placeholder.style.display = '';
    }
  }

  /** 追悼フォーム送信 */
  function handleMemorialFormSubmit(e) {
    e.preventDefault();
    showFormFeedback('memorialFormFeedback', '');

    var memorialId = safeStr($('memorialId').value);
    var sourceMonsterId = safeStr($('memorialSourceMonsterId').value);
    var name = safeStr($('memorialName').value);
    var species = safeStr($('memorialSpecies').value);
    var sex = $('memorialSex').value;
    var level = $('memorialLevel').value;
    var part = safeStr($('memorialPart').value);
    var place = safeStr($('memorialPlace').value);
    var cause = safeStr($('memorialCause').value);

    if (!name) {
      showFormFeedback('memorialFormFeedback', '名前は必須です。');
      $('memorialName').focus();
      return;
    }

    var data = {
      name: name,
      species: species,
      sex: sex,
      level: level,
      part: part,
      place: place,
      cause: cause,
      imageData: pendingMemorialImage || ''
    };

    if (memorialId) {
      // 編集（保存失敗時にロールバックできるよう退避）
      var existing = getMemorialById(memorialId);
      if (!existing) {
        showFormFeedback('memorialFormFeedback', '追悼データが見つかりませんでした。');
        return;
      }
      var backup = JSON.parse(JSON.stringify(existing));
      var updated = updateMemorial(memorialId, data);
      if (!updated) {
        showFormFeedback('memorialFormFeedback', '追悼データが見つかりませんでした。');
        return;
      }
      if (!saveState()) {
        // ロールバック
        var idx = state.memorials.findIndex(function (m) { return m.id === memorialId; });
        if (idx !== -1) state.memorials[idx] = backup;
        renderAll();
        showFormFeedback('memorialFormFeedback', '保存に失敗しました。画像サイズを小さくするか、不要なデータを整理してください。');
        return;
      }
      closeModal('memorialModal');
      renderAll();
      showToast('追悼カードを更新しました。', 'success');
      return;
    }

    // 新規（名簿からお別れ）
    var sourceMonster = sourceMonsterId ? getMonsterById(sourceMonsterId) : null;
    if (!sourceMonster) {
      showFormFeedback('memorialFormFeedback', '対象のモンスターが名簿に見つかりません。すでに移動済みの可能性があります。');
      return;
    }

    // 追悼に追加してから名簿から削除
    addMemorialFromMonster(sourceMonster, data);
    removeMonsterById(sourceMonster.id);

    // ルーレット選択中だった場合は解除
    if (currentPair.maleId === sourceMonster.id) currentPair.maleId = null;
    if (currentPair.femaleId === sourceMonster.id) currentPair.femaleId = null;

    if (!saveState()) {
      // 保存失敗時はロールバック（簡易：再読込を促す）
      showFormFeedback('memorialFormFeedback', '保存に失敗しました。容量不足の可能性があります。画像を外すか、データを整理してください。');
      // ロールバック：追悼を消して名簿へ戻す
      // 直近で追加した追悼（先頭）を探す
      var lastMemorial = state.memorials.find(function (m) { return m.originalMonsterId === sourceMonster.id && m.name === data.name; });
      if (lastMemorial) removeMemorialById(lastMemorial.id);
      // 名簿に戻す（同IDが無ければ）
      if (!getMonsterById(sourceMonster.id)) {
        state.monsters.push(sourceMonster);
      }
      return;
    }

    closeModal('memorialModal');
    renderAll();
    showToast('「' + name + '」を追悼の書に記録しました。', 'success');
  }

  /** 追悼カード削除（誤登録整理用） */
  function confirmDeleteMemorial() {
    var memorialId = safeStr($('memorialId').value);
    var memorial = memorialId ? getMemorialById(memorialId) : null;
    if (!memorial) return;
    showConfirm({
      title: '追悼カードを削除',
      message: '「' + memorial.name + '」の追悼カードを削除しますか？\n\nこの操作は取り消せません。',
      okLabel: '削除する',
      cancelLabel: 'キャンセル',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      var backup = JSON.parse(JSON.stringify(memorial));
      removeMemorialById(memorial.id);
      if (!saveState()) {
        state.memorials.unshift(backup);
        renderAll();
        return;
      }
      closeModal('memorialModal');
      renderAll();
      showToast('追悼カードを削除しました。', 'success');
    });
  }

  /** 追悼から名簿へ戻す確認 */
  function confirmRestoreMemorial(memorialId) {
    var memorial = getMemorialById(memorialId);
    if (!memorial) return;
    showConfirm({
      title: '名簿に戻す',
      message: '「' + memorial.name + '」を追悼の書から名簿へ戻しますか？\n\n※ 追悼カードは削除され、名簿にモンスターとして復帰します（ルーレット対象はOFFで復帰）。',
      okLabel: '名簿に戻す',
      cancelLabel: 'キャンセル',
      danger: false
    }).then(function (ok) {
      if (!ok) return;
      var backupMemorial = JSON.parse(JSON.stringify(memorial));
      var restored = restoreMemorialToRoster(memorialId);
      if (!restored) {
        showToast('復帰に失敗しました。', 'error');
        return;
      }
      if (!saveState()) {
        // ロールバック
        removeMonsterById(restored.id);
        state.memorials.unshift(backupMemorial);
        renderAll();
        return;
      }
      renderAll();
      showToast('「' + restored.name + '」を名簿に戻しました。', 'success');
    });
  }

  // ----------------------------------------------------------
  // 配合モーダル
  // ----------------------------------------------------------

  /** 配合モーダルを開く */
  function openPairingModal() {
    if (spinState.running) return;
    var male = currentPair.maleId ? getMonsterById(currentPair.maleId) : null;
    var female = currentPair.femaleId ? getMonsterById(currentPair.femaleId) : null;

    if (!male || !female) {
      showToast('先に♂と♀のペアを抽選してください。', 'error');
      return;
    }
    if (male.id === female.id) {
      showToast('同じモンスター同士は配合できません。', 'error');
      return;
    }

    // 表示をセット
    setText('pairingFatherName', male.name);
    setText('pairingFatherSpecies', male.species ? '（' + male.species + '）' : '');
    setText('pairingMotherName', female.name);
    setText('pairingMotherSpecies', female.species ? '（' + female.species + '）' : '');

    // フォーム初期化
    $('pairingForm').reset();
    $('childName').value = '';
    $('childSpecies').value = '';
    $('childSex').value = 'male';
    $('childLevel').value = '1';
    $('childPart').value = '';
    $('childMemo').value = '';
    showFormFeedback('pairingFormFeedback', '');

    openModal('pairingModal');
  }

  /** 配合確定 */
  function handlePairingFormSubmit(e) {
    e.preventDefault();
    showFormFeedback('pairingFormFeedback', '');

    var male = currentPair.maleId ? getMonsterById(currentPair.maleId) : null;
    var female = currentPair.femaleId ? getMonsterById(currentPair.femaleId) : null;
    if (!male || !female) {
      showFormFeedback('pairingFormFeedback', '親モンスターが見つかりません。ルーレットをやり直してください。');
      return;
    }
    if (male.id === female.id) {
      showFormFeedback('pairingFormFeedback', '同じモンスター同士は配合できません。');
      return;
    }

    var childName = safeStr($('childName').value);
    var childSpecies = safeStr($('childSpecies').value);
    var childSex = $('childSex').value;
    var childLevel = $('childLevel').value;
    var childPart = safeStr($('childPart').value);
    var childMemo = safeStr($('childMemo').value);

    if (!childName) {
      showFormFeedback('pairingFormFeedback', '子どもの名前は必須です。');
      $('childName').focus();
      return;
    }
    if (['male', 'female', 'bisexual'].indexOf(childSex) === -1) {
      showFormFeedback('pairingFormFeedback', '性別の値が不正です。');
      return;
    }

    // 親情報を自動でメモに追記（親情報が途中で切れないよう優先）
    var parentMemo = '親: ♂' + male.name + '（' + (male.species || '種族不明') + '）× ♀' + female.name + '（' + (female.species || '種族不明') + '）';
    if (childPart) parentMemo += ' / 誕生: ' + childPart;
    var mergedMemo = parentMemo;
    if (childMemo) {
      var suffix = ' / メモ: ';
      var maxMemoLen = MONSTER_MEMO_MAX - parentMemo.length - suffix.length;
      if (maxMemoLen > 0) {
        mergedMemo = parentMemo + suffix + childMemo.slice(0, maxMemoLen);
      } else {
        // 親情報が収まらない場合でも最低限親情報を優先（上限は超えないよう切り詰め）
        mergedMemo = parentMemo.slice(0, MONSTER_MEMO_MAX);
      }
    }
    if (mergedMemo.length > MONSTER_MEMO_MAX) mergedMemo = mergedMemo.slice(0, MONSTER_MEMO_MAX);

    // 1. 子を名簿に追加
    var child = addMonster({
      name: childName,
      species: childSpecies,
      sex: childSex,
      level: childLevel === '' ? 1 : childLevel,
      memo: mergedMemo,
      rouletteTarget: true
    });

    // 2. 配合履歴を追加
    addPairing(male, female, {
      id: child.id,
      name: child.name,
      species: child.species,
      sex: child.sex,
      level: child.level,
      part: childPart,
      memo: child.memo
    });

    // 3. 親2匹を名簿から削除
    removeMonsterById(male.id);
    removeMonsterById(female.id);

    // 4. ルーレット選択をクリア
    currentPair.maleId = null;
    currentPair.femaleId = null;

    if (!saveState()) {
      showFormFeedback('pairingFormFeedback', '保存に失敗しました。容量不足の可能性があります。');
      // ロールバック（簡易）：再読込を推奨するが、最低限戻す
      // 追加した子を消す
      removeMonsterById(child.id);
      // 履歴の先頭が今回のものなら消す
      if (state.pairings.length > 0 && state.pairings[0].child && state.pairings[0].child.id === child.id) {
        state.pairings.shift();
      }
      // 親を戻す（いなければ）
      if (!getMonsterById(male.id)) state.monsters.push(male);
      if (!getMonsterById(female.id)) state.monsters.push(female);
      renderAll();
      return;
    }

    closeModal('pairingModal');
    renderAll();
    setRouletteStatus('配合を記録しました。次のペアを抽選できます。', 'success');
    showToast('「' + child.name + '」が誕生！ 配合記録を保存しました。', 'success');
    // 名簿タブに切り替えると結果が見やすい
    switchTab('roster');
  }

  /** 配合取り消し確認 */
  function confirmUndoPairing(pairingId) {
    var pairing = getPairingById(pairingId);
    if (!pairing) return;
    var childName = pairing.child ? pairing.child.name : '不明';
    var fatherName = pairing.father ? pairing.father.name : '不明';
    var motherName = pairing.mother ? pairing.mother.name : '不明';

    showConfirm({
      title: '配合を取り消す',
      message: '次の配合記録を取り消しますか？\n\n' +
        '♂ ' + fatherName + ' × ♀ ' + motherName + ' → ' + childName + '\n\n' +
        '・親2匹を名簿に戻します（ルーレット対象はOFFで復帰）\n' +
        '・子どもが名簿に残っている場合は名簿から削除します\n' +
        '・この配合履歴は削除します\n\n※子どもが既に追悼の書へ送られている場合、子どもの記録は削除されません。',
      okLabel: '配合を取り消す',
      cancelLabel: 'キャンセル',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      var backupState = JSON.parse(JSON.stringify(state));
      var result = undoPairing(pairingId);
      if (!result.ok) {
        showToast(result.message || '取り消しに失敗しました。', 'error');
        return;
      }
      if (!saveState()) {
        state = backupState;
        renderAll();
        return;
      }
      renderAll();
      if (result.childStillExists) {
        showToast('配合を取り消しました（子どもは既に名簿にいないため削除されませんでした）。', 'info');
      } else {
        showToast('配合を取り消しました。親2匹を名簿に戻しました。', 'success');
      }
    });
  }

  // ----------------------------------------------------------
  // 8. 画像圧縮（長辺360px / JPEG圧縮 / DataURL保存）
  // ----------------------------------------------------------

  /**
   * 画像ファイルを縮小・JPEG圧縮してDataURLで返す
   * @param {File} file
   * @returns {Promise<string>}
   */
  function compressImageFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        reject(new Error('ファイルがありません。'));
        return;
      }
      if (!file.type || file.type.indexOf('image/') !== 0) {
        reject(new Error('画像ファイルを選んでください。'));
        return;
      }

      var reader = new FileReader();
      reader.onerror = function () {
        reject(new Error('画像ファイルの読み込みに失敗しました。'));
      };
      reader.onload = function (e) {
        var dataUrl = e.target.result;
        var img = new Image();
        img.onerror = function () {
          reject(new Error('画像を読み込めませんでした。'));
        };
        img.onload = function () {
          try {
            var width = img.naturalWidth || img.width;
            var height = img.naturalHeight || img.height;
            if (!width || !height) {
              reject(new Error('画像サイズを取得できませんでした。'));
              return;
            }

            var maxSize = MAX_IMAGE_SIZE;
            var scale = Math.min(1, maxSize / Math.max(width, height));
            var targetW = Math.max(1, Math.round(width * scale));
            var targetH = Math.max(1, Math.round(height * scale));

            var canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            var ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('画像の処理に失敗しました（Canvas未対応）。'));
              return;
            }

            // 背景を白で塗る（JPEGの透過対策）
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.drawImage(img, 0, 0, targetW, targetH);

            var compressed = canvas.toDataURL('image/jpeg', IMAGE_QUALITY);
            resolve(compressed);
          } catch (err) {
            reject(err || new Error('画像の圧縮に失敗しました。'));
          }
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  /** 追悼画像の選択処理 */
  function handleMemorialImageChange(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;

    showFormFeedback('memorialFormFeedback', '画像を処理中です...', true);
    compressImageFile(file).then(function (dataUrl) {
      pendingMemorialImage = dataUrl;
      applyMemorialImagePreview(dataUrl);
      showFormFeedback('memorialFormFeedback', '画像を圧縮して設定しました。保存すると反映されます。', true);
    }).catch(function (err) {
      console.error(err);
      showFormFeedback('memorialFormFeedback', err && err.message ? err.message : '画像の処理に失敗しました。');
      // 入力はクリア
      var input = $('memorialImageInput');
      if (input) input.value = '';
    });
  }

  /** 追悼画像を外す */
  function clearMemorialImage() {
    pendingMemorialImage = '';
    applyMemorialImagePreview('');
    var input = $('memorialImageInput');
    if (input) input.value = '';
  }

  // ----------------------------------------------------------
  // 9. エクスポート / インポート / サンプル / リセット
  // ----------------------------------------------------------

  /** JSONとして書き出す */
  function exportData() {
    try {
      var exportObj = {
        app: 'terry-sp-life-bind',
        version: APP_VERSION,
        exportedAt: nowISO(),
        data: state
      };
      var json = JSON.stringify(exportObj, null, 2);
      var blob = new Blob([json], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      var stamp = makeTimestampForFilename();
      a.href = url;
      a.download = 'terry-sp-adventure-book_' + stamp + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 0);
      showToast('JSONファイルを書き出しました。', 'success');
    } catch (e) {
      console.error(e);
      showToast('書き出しに失敗しました。', 'error');
    }
  }

  function makeTimestampForFilename() {
    var d = new Date();
    return d.getFullYear() +
      pad2(d.getMonth() + 1) +
      pad2(d.getDate()) + '_' +
      pad2(d.getHours()) +
      pad2(d.getMinutes()) +
      pad2(d.getSeconds());
  }

  /** インポートボタン → ファイル選択を開く */
  function triggerImport() {
    var input = $('importFileInput');
    if (input) {
      input.value = '';
      input.click();
    }
  }

  /** ファイル選択後のインポート処理 */
  function handleImportFileChange(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;

    var reader = new FileReader();
    reader.onerror = function () {
      showToast('ファイルの読み込みに失敗しました。', 'error');
    };
    reader.onload = function (ev) {
      var text = String(ev.target.result || '');
      var parsed;
      try {
        parsed = JSON.parse(text);
      } catch (err) {
        showToast('JSONファイルの形式が正しくありません。', 'error');
        return;
      }

      // 形式チェック（上書き前に行う）
      var validation = validateImportData(parsed);
      if (!validation.ok) {
        showToast('インポートできません：' + validation.message, 'error');
        return;
      }

      // 確認してから上書き
      showConfirm({
        title: 'JSONを復元（インポート）',
        message: '選択したファイルの内容で現在のデータを上書きします。\n\n' +
          'ファイル：' + file.name + '\n' +
          '名簿：' + validation.counts.monsters + '匹\n' +
          '追悼：' + validation.counts.memorials + '件\n' +
          '配合記録：' + validation.counts.pairings + '件\n\n' +
          '※ 現在のデータは失われます。必要なら先に書き出してください。',
        okLabel: '上書きして復元する',
        cancelLabel: 'キャンセル',
        danger: true
      }).then(function (ok) {
        if (!ok) return;
        var backupState = JSON.parse(JSON.stringify(state));
        var backupPair = { maleId: currentPair.maleId, femaleId: currentPair.femaleId };
        state = validation.normalized;
        // ルーレット選択は解除
        currentPair.maleId = null;
        currentPair.femaleId = null;
        if (!saveState()) {
          // 保存失敗時は元データを復元
          state = backupState;
          currentPair.maleId = backupPair.maleId;
          currentPair.femaleId = backupPair.femaleId;
          renderAll();
          resetMonsterForm();
          showToast('インポートの保存に失敗したため、元のデータを維持しました。', 'error');
          return;
        }
        renderAll();
        resetMonsterForm();
        showToast('データを復元しました。', 'success');
      });
    };
    reader.readAsText(file);
  }

  /** インポートデータの形式チェックと正規化 */
  function validateImportData(parsed) {
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, message: 'データがオブジェクトではありません。' };
    }

    // dataプロパティがある形式（このアプリの書き出し）と、state直置き形式の両方を許容
    var raw = null;
    if (parsed.data && typeof parsed.data === 'object') {
      raw = parsed.data;
    } else if (Array.isArray(parsed.monsters) || Array.isArray(parsed.memorials) || Array.isArray(parsed.pairings)) {
      raw = parsed;
    } else {
      return { ok: false, message: 'このアプリのバックアップJSONではないようです。' };
    }

    // 必須っぽい配列の型チェック（存在する場合）
    if (raw.monsters !== undefined && !Array.isArray(raw.monsters)) {
      return { ok: false, message: 'monsters の形式が不正です。' };
    }
    if (raw.memorials !== undefined && !Array.isArray(raw.memorials)) {
      return { ok: false, message: 'memorials の形式が不正です。' };
    }
    if (raw.pairings !== undefined && !Array.isArray(raw.pairings)) {
      return { ok: false, message: 'pairings の形式が不正です。' };
    }

    var normalized = normalizeState(raw);

    return {
      ok: true,
      normalized: normalized,
      counts: {
        monsters: normalized.monsters.length,
        memorials: normalized.memorials.length,
        pairings: normalized.pairings.length
      }
    };
  }

  /** サンプルデータ投入 */
  function loadSampleData() {
    showConfirm({
      title: 'サンプルデータを入れる',
      message: 'パート1のサンプルモンスター9匹を名簿に追加します。\n\n既存のデータは消えません。\n（同じサンプルを何度も入れると重複します）',
      okLabel: 'サンプルを追加する',
      cancelLabel: 'キャンセル',
      danger: false
    }).then(function (ok) {
      if (!ok) return;
      var samples = [
        { name: 'スラぼう', species: 'スライム', sex: 'male', level: 5, rouletteTarget: true, memo: 'サンプル' },
        { name: 'ホイミン', species: 'ホイミスライム', sex: 'male', level: 5, rouletteTarget: true, memo: 'サンプル' },
        { name: 'わさびなす', species: 'ナスビナーラ', sex: 'female', level: 5, rouletteTarget: true, memo: 'サンプル' },
        { name: 'ドラー', species: 'ドラキー', sex: 'male', level: 4, rouletteTarget: true, memo: 'サンプル' },
        { name: 'ラルクヘア', species: 'アントベア', sex: 'male', level: 4, rouletteTarget: true, memo: 'サンプル' },
        { name: 'アンジェラ・アキ', species: 'アントベア', sex: 'female', level: 3, rouletteTarget: true, memo: 'サンプル' },
        { name: 'ギャオス', species: 'ドラキー', sex: 'female', level: 3, rouletteTarget: true, memo: 'サンプル' },
        { name: '砂肝', species: 'ピッキー', sex: 'male', level: 4, rouletteTarget: true, memo: 'サンプル' },
        { name: 'ライム', species: 'スライム', sex: 'female', level: 1, rouletteTarget: true, memo: 'サンプル' }
      ];
      samples.forEach(function (s) { addMonster(s); });
      if (!saveState()) {
        // 失敗時は追加分を取り除く（末尾9件が今回追加分）
        state.monsters.splice(-samples.length, samples.length);
        renderAll();
        return;
      }
      renderAll();
      showToast('サンプルデータ（9匹）を追加しました。', 'success');
      switchTab('roster');
    });
  }

  /** 全データリセット（2段階確認） */
  function resetAllData() {
    showConfirm({
      title: '全データをリセット（1/2）',
      message: '名簿・追悼の書・配合記録のすべてを削除します。\n\nこの操作は元に戻せません。よろしいですか？',
      okLabel: '次へ進む',
      cancelLabel: 'キャンセル',
      danger: true
    }).then(function (ok1) {
      if (!ok1) return;
      showConfirm({
        title: '本当に全データを削除します（2/2）',
        message: '最終確認です。\nすべてのデータを削除して初期状態に戻します。\n\n必要なデータは先に「JSONを書き出す」でバックアップしてください。',
        okLabel: 'すべて削除する',
        cancelLabel: 'やめる',
        danger: true
      }).then(function (ok2) {
        if (!ok2) return;
        var backupState = JSON.parse(JSON.stringify(state));
        state = createEmptyState();
        currentPair.maleId = null;
        currentPair.femaleId = null;
        stopSpin();
        if (!saveState()) {
          state = backupState;
          renderAll();
          return;
        }
        renderAll();
        resetMonsterForm();
        showToast('全データをリセットしました。', 'success');
        switchTab('roster');
      });
    });
  }

  // ----------------------------------------------------------
  // 10. コンパクト表示モード / イベント初期化
  // ----------------------------------------------------------

  /** コンパクト表示モードを適用 */
  function applyCompactMode() {
    var app = $('app');
    var btn = $('compactToggle');
    var stateText = $('compactToggleState');
    var on = !!state.settings.compactMode;

    if (app) app.classList.toggle('is-compact', on);
    if (btn) {
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    if (stateText) stateText.textContent = on ? 'ON' : 'OFF';
  }

  /** コンパクト表示モードの切替 */
  function toggleCompactMode() {
    state.settings.compactMode = !state.settings.compactMode;
    applyCompactMode();
    saveState();
    showToast(state.settings.compactMode ? '録画用コンパクト表示をONにしました。' : '録画用コンパクト表示をOFFにしました。', 'info');
  }

  /** タブイベントを設定 */
  function bindTabs() {
    var buttons = document.querySelectorAll('.tab-btn[data-tab]');
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var tab = btn.getAttribute('data-tab');
        if (tab) switchTab(tab);
      });
    });
  }

  /** 名簿フォームのイベント */
  function bindRosterForm() {
    var form = $('monsterForm');
    if (form) form.addEventListener('submit', handleMonsterFormSubmit);

    var cancel = $('monsterCancelBtn');
    if (cancel) cancel.addEventListener('click', function () {
      resetMonsterForm();
    });

    var deleteBtn = $('monsterDeleteBtn');
    if (deleteBtn) deleteBtn.addEventListener('click', confirmDeleteMonsterFromForm);

    var targetToggle = $('monsterRouletteTarget');
    if (targetToggle) targetToggle.addEventListener('change', updateRouletteTargetToggleText);

    // フィルター
    var filterSex = $('filterSex');
    if (filterSex) {
      filterSex.addEventListener('change', function () {
        state.settings.rosterFilterSex = filterSex.value;
        saveState();
        renderRoster();
      });
    }
    var filterTargetOnly = $('filterTargetOnly');
    if (filterTargetOnly) {
      filterTargetOnly.addEventListener('change', function () {
        state.settings.rosterFilterTargetOnly = !!filterTargetOnly.checked;
        saveState();
        renderRoster();
      });
    }
  }

  /** ルーレットのイベント */
  function bindRoulette() {
    var spinBothBtn = $('spinBothBtn');
    var rerollMaleBtn = $('rerollMaleBtn');
    var rerollFemaleBtn = $('rerollFemaleBtn');
    var skipBtn = $('skipRouletteBtn');
    var confirmBtn = $('confirmPairBtn');

    if (spinBothBtn) spinBothBtn.addEventListener('click', spinBoth);
    if (rerollMaleBtn) rerollMaleBtn.addEventListener('click', rerollMale);
    if (rerollFemaleBtn) rerollFemaleBtn.addEventListener('click', rerollFemale);
    if (skipBtn) skipBtn.addEventListener('click', skipSpin);
    if (confirmBtn) confirmBtn.addEventListener('click', openPairingModal);
  }

  /** 追悼モーダルのイベント */
  function bindMemorialModal() {
    var form = $('memorialForm');
    if (form) form.addEventListener('submit', handleMemorialFormSubmit);

    var closeBtn = $('memorialModalClose');
    var cancelBtn = $('memorialCancelBtn');
    if (closeBtn) closeBtn.addEventListener('click', function () { closeModal('memorialModal'); });
    if (cancelBtn) cancelBtn.addEventListener('click', function () { closeModal('memorialModal'); });
    var delBtn = $('memorialDeleteBtn');
    if (delBtn) delBtn.addEventListener('click', confirmDeleteMemorial);

    var imageInput = $('memorialImageInput');
    if (imageInput) imageInput.addEventListener('change', handleMemorialImageChange);

    var clearImageBtn = $('memorialImageClearBtn');
    if (clearImageBtn) clearImageBtn.addEventListener('click', clearMemorialImage);

    // オーバーレイクリックで閉じる
    var overlay = $('memorialModal');
    if (overlay) {
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) closeModal('memorialModal');
      });
    }

    var sort = $('memorialSort');
    if (sort) {
      sort.addEventListener('change', function () {
        state.settings.memorialSort = sort.value;
        saveState();
        renderMemorials();
      });
    }
  }

  /** 配合モーダルのイベント */
  function bindPairingModal() {
    var form = $('pairingForm');
    if (form) form.addEventListener('submit', handlePairingFormSubmit);

    var closeBtn = $('pairingModalClose');
    var cancelBtn = $('pairingCancelBtn');
    if (closeBtn) closeBtn.addEventListener('click', function () { closeModal('pairingModal'); });
    if (cancelBtn) cancelBtn.addEventListener('click', function () { closeModal('pairingModal'); });

    var overlay = $('pairingModal');
    if (overlay) {
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) closeModal('pairingModal');
      });
    }
  }

  /** 確認モーダルのイベント */
  function bindConfirmModal() {
    var okBtn = $('confirmModalOkBtn');
    var cancelBtn = $('confirmModalCancelBtn');
    var closeBtn = $('confirmModalClose');
    var overlay = $('confirmModal');

    if (okBtn) okBtn.addEventListener('click', function () { resolveConfirm(true); });
    if (cancelBtn) cancelBtn.addEventListener('click', function () { resolveConfirm(false); });
    if (closeBtn) closeBtn.addEventListener('click', function () { resolveConfirm(false); });
    if (overlay) {
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) resolveConfirm(false);
      });
    }
  }

  /** データ管理ボタンのイベント */
  function bindDataActions() {
    var exportBtn = $('exportBtn');
    var importBtn = $('importBtn');
    var importInput = $('importFileInput');
    var sampleBtn = $('loadSampleBtn');
    var resetBtn = $('resetAllBtn');

    if (exportBtn) exportBtn.addEventListener('click', exportData);
    if (importBtn) importBtn.addEventListener('click', triggerImport);
    if (importInput) importInput.addEventListener('change', handleImportFileChange);
    if (sampleBtn) sampleBtn.addEventListener('click', loadSampleData);
    if (resetBtn) resetBtn.addEventListener('click', resetAllData);
  }

  /** ヘッダー操作 */
  function bindHeader() {
    var compactToggle = $('compactToggle');
    if (compactToggle) compactToggle.addEventListener('click', toggleCompactMode);
  }

  /** ESCキーでモーダルを閉じる */
  function bindGlobalKeys() {
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' || e.key === 'Esc') {
        // 確認モーダルが最優先
        var confirmModal = $('confirmModal');
        if (confirmModal && confirmModal.classList.contains('is-open')) {
          resolveConfirm(false);
          return;
        }
        var memorialModal = $('memorialModal');
        if (memorialModal && memorialModal.classList.contains('is-open')) {
          closeModal('memorialModal');
          return;
        }
        var pairingModal = $('pairingModal');
        if (pairingModal && pairingModal.classList.contains('is-open')) {
          closeModal('pairingModal');
          return;
        }
      }
    });
  }

  /** 初期化 */
  function init() {
    loadState();
    bindTabs();
    bindHeader();
    bindRosterForm();
    bindRoulette();
    bindMemorialModal();
    bindPairingModal();
    bindConfirmModal();
    bindDataActions();
    bindGlobalKeys();

    resetMonsterForm();
    renderAll();
    updateRouletteTargetToggleText();

    // 起動時にペアが作れない場合はさりげなく案内（エラーではない）
    if (state.monsters.length > 0 && getValidPairs().length === 0) {
      setRouletteStatus(getNoPairMessage(), 'error');
    } else {
      setRouletteStatus('「♂と♀を同時に抽選！」を押して運命を決めよう。', '');
    }
  }

  // DOM準備後に初期化（deferでも念のため）
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
