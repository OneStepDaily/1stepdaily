/* ============================================================
   ONE STEP DAILY — site logic
   Members: join with a name (no account), check in, upload a
   recording, share a gallery photo.
   Owner: signs in (footer link) to post the verse of the day,
   remove posts, see storage, and run the 7-day cleanup.
   ============================================================ */
(function () {
  "use strict";
  var C = window.OSD_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };
  var sb = null;
  try {
    if (window.supabase && C.SUPABASE_URL && C.SUPABASE_URL.indexOf("PASTE_") === -1) {
      sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
    }
  } catch (e) { sb = null; }

  var state = { members: [], checkins: [], recordings: [], verses: [], gallery: [], owner: false, session: null };
  var recShown = 10;

  /* ---------- small helpers ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function keyOf(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function todayKey() { return keyOf(new Date()); }
  function parseKey(k) { var p = k.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(k, n) { var d = parseKey(k); d.setDate(d.getDate() + n); return keyOf(d); }
  function cutoffKey() { return addDays(todayKey(), -((C.KEEP_DAYS || 7) - 1)); }
  function fmtDay(k) {
    try { return parseKey(k).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }); }
    catch (e) { return k; }
  }
  function fmtBytes(b) {
    if (b >= 1073741824) return (b / 1073741824).toFixed(2) + " GB";
    if (b >= 1048576) return (b / 1048576).toFixed(1) + " MB";
    return Math.round(b / 1024) + " KB";
  }
  function store(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function recall(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
  }
  var toastTimer;
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 4200);
  }
  function mediaUrl(row) {
    if (row.url) return row.url;
    if (!row.path || !sb) return "";
    return sb.storage.from(C.BUCKET).getPublicUrl(row.path).data.publicUrl;
  }
  function friendlyError(e) {
    var m = (e && (e.message || e.error_description || e.error)) || "";
    if (/fetch|network|Failed/i.test(m)) return "No connection — please try again. · 인터넷 연결을 확인해 주세요.";
    return "Something went wrong — please try again. · 다시 시도해 주세요." + (m ? " (" + m + ")" : "");
  }

  /* ---------- mobile menu ---------- */
  $("menuBtn").addEventListener("click", function () {
    var open = $("navLinks").classList.toggle("open");
    this.setAttribute("aria-expanded", open ? "true" : "false");
  });
  $("navLinks").addEventListener("click", function (e) {
    if (e.target.tagName === "A") { this.classList.remove("open"); $("menuBtn").setAttribute("aria-expanded", "false"); }
  });

  /* ---------- 125-day plan: today's chapter ---------- */
  var BOOKS = [["Ruth", "룻기", 4], ["Matthew", "마태복음", 28], ["Jonah", "요나", 4], ["Mark", "마가복음", 16],
               ["Luke", "누가복음", 24], ["John", "요한복음", 21], ["Acts", "사도행전", 28]];
  function chapterForDay(n) { // n = 1..125
    var left = n;
    for (var i = 0; i < BOOKS.length; i++) {
      if (left <= BOOKS[i][2]) return { en: BOOKS[i][0], ko: BOOKS[i][1], ch: left };
      left -= BOOKS[i][2];
    }
    return null;
  }
  function renderToday() {
    var start = parseKey(C.CHALLENGE_START || "2026-12-04");
    var now = parseKey(todayKey());
    var day = Math.round((now - start) / 86400000) + 1;
    var box = $("todayBox"), c;
    if (day < 1) {
      c = chapterForDay(1);
      box.innerHTML = "Starts <b>Friday, December 4</b> — Day 1: <b>Ruth 1</b> · <span lang=\"ko\">12월 4일 금요일 시작 — 첫날: 룻기 1장</span>";
      $("recChapter").placeholder = "e.g. Ruth 1";
    } else if (day <= 125) {
      c = chapterForDay(day);
      box.innerHTML = "Day " + day + " of 125 · Today: <b>" + c.en + " " + c.ch + "</b> · <span lang=\"ko\">오늘: " + c.ko + " " + c.ch + "장</span>";
      $("recChapter").value = c.en + " " + c.ch;
      var el = document.querySelector('.plan-book[data-book="' + c.en + '"]');
      if (el) el.classList.add("today");
    } else {
      box.innerHTML = "The 125-day walk finished on April 7, 2027. Keep walking — one step daily. · <span lang=\"ko\">125일 완주! 계속 걸어요.</span>";
    }
    box.hidden = false;
  }

  /* ---------- loading data ---------- */
  async function fetchAll(build) {
    var out = [], from = 0, size = 1000;
    for (;;) {
      var res = await build().range(from, from + size - 1);
      if (res.error) throw res.error;
      out = out.concat(res.data || []);
      if (!res.data || res.data.length < size) break;
      from += size;
    }
    return out;
  }
  async function loadAll() {
    if (!sb) return;
    var cut = cutoffKey();
    var memberCols = state.owner ? "*" : "id,name,note,plan,is_youth,created_at";
    var r = await Promise.all([
      fetchAll(function () { return sb.from("osd_members").select(memberCols).order("created_at", { ascending: true }); }),
      fetchAll(function () { return sb.from("osd_checkins").select("name,day").order("id", { ascending: true }); }),
      sb.from("osd_recordings").select("*").gte("day", cut).eq("removed", false).order("created_at", { ascending: false }).limit(300),
      sb.from("osd_verses").select("*").order("day", { ascending: false }).order("created_at", { ascending: false }).limit(10),
      sb.from("osd_gallery").select("*").gte("day", cut).eq("removed", false).order("created_at", { ascending: false }).limit(200),
      sb.from("osd_pages").select("*").order("created_at", { ascending: false }).limit(2000)
    ]);
    state.members = r[0]; state.checkins = r[1];
    state.recordings = r[2].data || []; state.verses = r[3].data || []; state.gallery = r[4].data || [];
    state.pages = r[5].error ? [] : (r[5].data || []); // photo check-ins ("reading along"); [] until add-photo-checkins.sql is run
    render();
  }
  async function refresh() {
    try { await loadAll(); } catch (e) { console.error(e); toast(friendlyError(e)); }
  }

  /* ---------- rendering ---------- */
  function render() {
    renderRoster(); renderNameSelects(); renderRecordings(); renderVerses(); renderGallery(); renderPages();
    if (state.owner) renderStorage();
  }
  function renderRoster() {
    $("totalSteps").textContent = state.checkins.length.toLocaleString();
    var list = $("rosterList");
    if (!state.members.length) { list.innerHTML = '<li class="empty">No one has joined yet — be the first.</li>'; return; }
    var counts = {}, today = {}, tk = todayKey();
    state.checkins.forEach(function (c) { counts[c.name] = (counts[c.name] || 0) + 1; if (c.day === tk) today[c.name] = true; });
    var pgDays = {}, pgToday = {};
    (state.pages || []).forEach(function (p) { pgDays[p.name] = pgDays[p.name] || {}; pgDays[p.name][p.day] = true; if (p.day === tk) pgToday[p.name] = true; });
    list.innerHTML = state.members.map(function (m) {
      var extra = "";
      if (state.owner && m.is_youth) extra = '<div class="note">Age ' + esc(m.age) + " · Parent: " + esc(m.parent_name) + " · " + esc(m.parent_contact) + "</div>";
      else if (state.owner && m.email) extra = '<div class="note">' + esc(m.email) + "</div>";
      return '<li class="roster-item"><div><span class="who">' + esc(m.name) + "</span>" +
        (m.is_youth ? '<span class="badge-youth">YOUTH</span>' : "") +
        (m.plan === "own" ? '<span class="badge-plan">OWN LOG</span>' : "") +
        (m.note ? '<div class="note">' + esc(m.note) + "</div>" : "") + extra +
        '</div><span class="badge">' + (today[m.name] ? '<span class="today-dot">✓ today</span><br>' : (pgToday[m.name] ? '<span class="reading-dot">📖 reading along</span><br>' : "")) +
        (counts[m.name] || 0) + " step" + ((counts[m.name] || 0) === 1 ? "" : "s") +
        (pgDays[m.name] ? '<br><span class="reading-dot">📖 ' + Object.keys(pgDays[m.name]).length + " photo day" + (Object.keys(pgDays[m.name]).length === 1 ? "" : "s") + "</span>" : "") + "</span></li>";
    }).join("");
  }
  function renderNameSelects() {
    var mine = recall("osd_name");
    ["checkinName", "recName", "gName"].forEach(function (id) {
      var sel = $(id), cur = sel.value || mine || "";
      var first = id === "checkinName" ? "Choose your name · 이름 선택" : (state.members.length ? "Choose your name · 이름 선택" : "Join the walk first");
      sel.innerHTML = '<option value="">' + first + "</option>" + state.members.map(function (m) {
        return '<option value="' + esc(m.name) + '">' + esc(m.name) + "</option>";
      }).join("");
      if (cur && state.members.some(function (m) { return m.name === cur; })) sel.value = cur;
    });
  }
  function ownerX(kind, id) {
    return state.owner ? '<button type="button" class="owner-x" data-kind="' + kind + '" data-id="' + id + '">Remove</button>' : "";
  }
  function renderRecordings() {
    var feed = $("recFeed"), items = state.recordings;
    if (!items.length) { feed.innerHTML = '<li class="feed-empty">No recordings this week yet — yours could be the first.</li>'; $("moreBtn").hidden = true; return; }
    feed.innerHTML = items.slice(0, recShown).map(function (r) {
      return '<li><div class="rec-head"><span><span class="rec-who">' + esc(r.name) + '</span> · <span class="rec-ch">' + esc(r.chapter) +
        '</span></span><span class="rec-date">' + fmtDay(r.day) + "</span></div>" +
        '<audio controls preload="none" src="' + esc(mediaUrl(r)) + '"></audio>' + ownerX("rec", r.id) + "</li>";
    }).join("");
    $("moreBtn").hidden = items.length <= recShown;
  }
  function renderVerses() {
    var cut = cutoffKey();
    var withPhoto = state.verses.filter(function (v) { return !v.removed && (v.path || v.url) && v.day >= cut; });
    var latest = state.verses[0];
    var feature = $("verseFeature");
    if (!latest) { feature.innerHTML = '<div class="verse-empty">The first handwritten verse is coming soon.</div>'; }
    else {
      var hasPhoto = !latest.removed && (latest.path || latest.url) && latest.day >= cut;
      feature.innerHTML =
        (hasPhoto ? '<button type="button" class="verse-photo" data-lb="' + esc(mediaUrl(latest)) + '" data-cap="' + esc(latest.ref) +
          '"><img src="' + esc(mediaUrl(latest)) + '" alt="Handwritten verse: ' + esc(latest.ref) + '"></button>' : "") +
        '<div class="verse-meta"' + (hasPhoto ? "" : ' style="grid-column:1/-1"') + '><div class="verse-date">' + fmtDay(latest.day) + "</div>" +
        '<div class="verse-ref">' + esc(latest.ref) + "</div>" +
        (latest.body ? '<div class="verse-txt">' + esc(latest.body) + "</div>" : "") +
        (state.owner ? '<p><button type="button" class="owner-x" data-edit="' + latest.id + '">Edit</button>' + ownerX("verse", latest.id) + "</p>" : "") +
        "</div>";
    }
    var earlier = withPhoto.filter(function (v) { return !latest || v.id !== latest.id; });
    $("verseArchiveWrap").hidden = !earlier.length;
    $("verseArchive").innerHTML = earlier.map(function (v) {
      return '<div class="verse-card"><button type="button" class="thumb" data-lb="' + esc(mediaUrl(v)) + '" data-cap="' + esc(v.ref) +
        '"><img loading="lazy" src="' + esc(mediaUrl(v)) + '" alt="' + esc(v.ref) + '"></button><div class="c-ref">' + esc(v.ref) +
        '</div><div class="c-date">' + fmtDay(v.day) + "</div>" +
        (state.owner ? '<div><button type="button" class="owner-x" data-edit="' + v.id + '">Edit</button>' + ownerX("verse", v.id) + "</div>" : "") + "</div>";
    }).join("");
  }
  function renderPages() {
    var feed = $("pgFeed"); if (!feed) return;
    var cut = cutoffKey();
    var items = (state.pages || []).filter(function (p) { return !p.removed && p.path && p.day >= cut; }).slice(0, 24);
    feed.innerHTML = items.map(function (p) {
      var cap = p.name + " · " + p.chapter + " · " + fmtDay(p.day);
      return '<li><button type="button" class="thumb" data-lb="' + esc(mediaUrl(p)) + '" data-cap="' + esc(cap) + '"><img loading="lazy" src="' +
        esc(mediaUrl(p)) + '" alt="' + esc(p.chapter) + '"></button><div class="pg-who">' + esc(p.name) + "</div><div>" + esc(p.chapter) + "</div>" +
        ownerX("page", p.id) + "</li>";
    }).join("");
  }
  function renderGallery() {
    var wall = $("gWall");
    if (!state.gallery.length) { wall.innerHTML = '<div class="g-empty">No photos yet — yours could be the first. · 첫 사진을 올려 주세요!</div>'; return; }
    wall.innerHTML = state.gallery.map(function (g) {
      var cap = g.name + " · " + g.ref + (g.note ? " — " + g.note : "");
      return '<div class="g-card"><button type="button" class="thumb" data-lb="' + esc(mediaUrl(g)) + '" data-cap="' + esc(cap) +
        '"><img loading="lazy" src="' + esc(mediaUrl(g)) + '" alt="' + esc(g.ref) + '"></button><div class="g-who">' + esc(g.name) +
        '</div><div class="c-ref" style="font-family:Fraunces,serif;font-style:italic;color:var(--gold-deep)">' + esc(g.ref) +
        '</div><div class="c-date">' + fmtDay(g.day) + "</div>" + ownerX("gal", g.id) + "</div>";
    }).join("");
  }
  async function renderStorage() {
    if (!sb) return;
    try {
      var r = await Promise.all([
        sb.from("osd_recordings").select("size").eq("removed", false).not("path", "is", null),
        sb.from("osd_gallery").select("size").eq("removed", false).not("path", "is", null),
        sb.from("osd_verses").select("size").eq("removed", false).not("path", "is", null),
        sb.from("osd_pages").select("size").eq("removed", false).not("path", "is", null)
      ]);
      var total = 0, files = 0;
      r.forEach(function (x) { (x.data || []).forEach(function (row) { total += Number(row.size) || 0; files++; }); });
      var limit = C.STORAGE_LIMIT_BYTES || 1073741824, pct = Math.min(100, total / limit * 100);
      $("storageLine").textContent = "Storage (owner only): " + fmtBytes(total) + " of " + fmtBytes(limit) + " · " + files + " files · " + pct.toFixed(1) + "% ";
      var fill = $("storageFill"); fill.style.width = pct + "%";
      fill.className = "storage-fill" + (pct > 85 ? " hot" : pct > 60 ? " warm" : "");
      $("storage").hidden = false;
    } catch (e) { console.error(e); }
  }

  /* ---------- lightbox ---------- */
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-lb]");
    if (!t) return;
    $("lbImg").src = t.getAttribute("data-lb");
    $("lbCap").textContent = t.getAttribute("data-cap") || "";
    $("lightbox").hidden = false;
  });
  function closeLb() { $("lightbox").hidden = true; $("lbImg").removeAttribute("src"); }
  $("lbClose").addEventListener("click", closeLb);
  $("lightbox").addEventListener("click", function (e) { if (e.target === this) closeLb(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") { closeLb(); $("loginModal").hidden = true; } });

  /* ---------- join ---------- */
  function needDb(msgEl) {
    if (sb) return false;
    msgEl.textContent = "Saving isn't connected yet. Please email onestepdaily108@gmail.com.";
    return true;
  }
  /* ---------- new-member email to the owner ----------
     Sends a short email to onestepdaily108@gmail.com through FormSubmit
     (free, no account). The very first time, FormSubmit emails the owner an
     "Activate" link: click it once, and every new member after that arrives
     as an email. If the email ever fails, the member still joins normally. */
  var NOTIFY_URL = "https://formsubmit.co/ajax/onestepdaily108@gmail.com";
  function notifyOwner(row) {
    try {
      var who = row.is_youth ? "Youth (age " + row.age + ")" : "Adult";
      var body = {
        _subject: "New member on One Step Daily: " + row.name,
        _template: "table",
        _captcha: "false",
        Name: row.name,
        Type: who,
        "Reading now": row.note || "-",
        "Reading log": row.plan || "-",
        Email: row.email || "-",
        "Parent / guardian": row.parent_name ? row.parent_name + " (" + (row.parent_contact || "-") + ")" : "-",
        Joined: new Date().toLocaleString()
      };
      fetch(NOTIFY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(body)
      }).catch(function () {});
    } catch (e) {}
  }
  async function addMember(row, msgEl, btn) {
    if (needDb(msgEl)) return false;
    btn.disabled = true; msgEl.textContent = "Saving… · 저장 중…";
    try {
      var res = await sb.from("osd_members").insert(row);
      if (res.error) {
        if (res.error.code === "23505") {
          msgEl.textContent = "“" + row.name + "” is already on the walk. If that's you, you're in! Otherwise add a last initial (e.g. " + row.name + " K). · 이미 있는 이름이에요.";
          store("osd_name", row.name); renderNameSelects();
          return false;
        }
        throw res.error;
      }
      store("osd_name", row.name);
      notifyOwner(row);
      msgEl.textContent = "Welcome, " + row.name + "! You're on the walk. 🙏 · 환영합니다!";
      await refresh();
      return true;
    } catch (e) { msgEl.textContent = friendlyError(e); return false; }
    finally { btn.disabled = false; }
  }
  $("joinForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var name = $("nameInput").value.trim().replace(/\s+/g, " ");
    if (!name) { $("formMsg").textContent = "Please type your name. · 이름을 적어 주세요."; return; }
    var email = $("emailInput").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $("formMsg").textContent = "Please type your email (only the organizer sees it). · 이메일을 적어 주세요 (운영자만 볼 수 있어요)."; $("emailInput").focus(); return; }
    var ok = await addMember({
      name: name, note: $("noteInput").value.trim() || null, email: email, plan: $("planInput").value
    }, $("formMsg"), this.querySelector("button"));
    if (ok) this.reset();
  });
  $("youthToggle").addEventListener("click", function () {
    var p = $("youthPanel"); p.hidden = !p.hidden;
    this.setAttribute("aria-expanded", p.hidden ? "false" : "true");
  });
  function youthReady() {
    $("youthSubmit").disabled = !($("youthName").value.trim() && $("youthAge").value && $("parentName").value.trim() &&
      $("parentContact").value.trim() && $("parentConsent").checked);
  }
  ["youthName", "youthAge", "parentName", "parentContact", "parentConsent"].forEach(function (id) {
    $(id).addEventListener("input", youthReady); $(id).addEventListener("change", youthReady);
  });
  $("youthSubmit").addEventListener("click", async function () {
    var ok = await addMember({
      name: $("youthName").value.trim().replace(/\s+/g, " "), note: $("youthNote").value.trim() || null, plan: $("youthPlan").value,
      is_youth: true, age: parseInt($("youthAge").value, 10), parent_name: $("parentName").value.trim(),
      parent_contact: $("parentContact").value.trim(), parent_consent: true
    }, $("youthMsg"), this);
    if (ok) {
      ["youthName", "youthNote", "parentName", "parentContact"].forEach(function (id) { $(id).value = ""; });
      $("youthAge").value = ""; $("parentConsent").checked = false; youthReady();
    }
  });

  /* ---------- check-in ---------- */
  async function checkIn(name) {
    var res = await sb.from("osd_checkins").insert({ name: name, day: todayKey() });
    if (res.error && res.error.code !== "23505") throw res.error;
    return !res.error; // false = already checked in today
  }
  // A step is logged only by uploading a recording (decided Dec 5, 2026).
  // This button just takes the member to the upload form with their name picked.
  $("checkinBtn").addEventListener("click", function () {
    var name = $("checkinName").value;
    if (name) { store("osd_name", name); $("recName").value = name; }
    $("checkinMsg").textContent = "";
    var target = $("listen");
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(function () { try { $("recChapter").focus({ preventScroll: true }); } catch (e) {} }, 600);
  });
  $("moreBtn").addEventListener("click", function () { recShown += 10; renderRecordings(); });

  /* ---------- photo check-in: "reading along" (not a challenge step) ---------- */
  $("pgBtn").addEventListener("click", async function () {
    var msg = $("pgMsg"), name = $("checkinName").value, chapter = $("pgChapter").value.trim(), file = $("pgFile").files[0];
    if (needDb(msg)) return;
    if (!name) { msg.textContent = "Choose your name above first. Not on the list? Join the walk. · 위에서 이름을 골라 주세요."; return; }
    if (!chapter) { msg.textContent = "Type the chapter you read (e.g. Ruth 2). · 읽은 장을 적어 주세요."; return; }
    if (!file) { msg.textContent = "Choose a photo of the page first. · 사진을 골라 주세요."; return; }
    var btn = this; btn.disabled = true; msg.textContent = "Uploading… · 올리는 중…";
    try {
      var img = await shrinkImage(file), day = todayKey(), path = "pages/" + day + "/" + uid() + "." + img.ext;
      await uploadWithProgress(path, img.blob, img.type);
      var res = await sb.from("osd_pages").insert({ name: name, chapter: chapter, day: day, path: path, size: img.blob.size });
      if (res.error) throw res.error;
      store("osd_name", name);
      msg.textContent = "Thanks, " + name + "! You're reading along today 📖 (upload a recording to count it as a challenge step). · 함께 읽기 완료! (챌린지 인정은 녹음으로)";
      $("pgChapter").value = ""; $("pgFile").value = ""; $("pgFileName").textContent = "No photo chosen"; $("pgPreview").hidden = true;
      await refresh();
    } catch (e) { console.error(e); msg.textContent = friendlyError(e); }
    finally { btn.disabled = false; }
  });

  /* ---------- uploads ---------- */
  function uploadWithProgress(path, blob, contentType, onProgress) {
    return new Promise(function (resolve, reject) {
      var token = state.session && state.session.access_token;
      var xhr = new XMLHttpRequest();
      xhr.open("POST", C.SUPABASE_URL + "/storage/v1/object/" + C.BUCKET + "/" + path.split("/").map(encodeURIComponent).join("/"));
      // Publishable keys go in the apikey header only; a Bearer token is sent only for a signed-in owner.
      if (token) xhr.setRequestHeader("Authorization", "Bearer " + token);
      else if (C.SUPABASE_ANON_KEY.indexOf("eyJ") === 0) xhr.setRequestHeader("Authorization", "Bearer " + C.SUPABASE_ANON_KEY);
      xhr.setRequestHeader("apikey", C.SUPABASE_ANON_KEY);
      xhr.setRequestHeader("Content-Type", contentType);
      xhr.setRequestHeader("x-upsert", "false");
      xhr.setRequestHeader("cache-control", "max-age=31536000");
      if (onProgress && xhr.upload) xhr.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else { var m = xhr.responseText; try { m = JSON.parse(m).message || m; } catch (e) {} reject(new Error(m || ("Upload failed (" + xhr.status + ")"))); }
      };
      xhr.onerror = function () { reject(new Error("Network error during upload")); };
      xhr.send(blob);
    });
  }
  function extOf(file, fallback) {
    var m = /\.([a-z0-9]{2,5})$/i.exec(file.name || "");
    return m ? m[1].toLowerCase() : fallback;
  }
  function shrinkImage(file) { // resize to max 2000px JPEG; falls back to the original file
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        try {
          var max = 2000, w = img.naturalWidth, h = img.naturalHeight, s = Math.min(1, max / Math.max(w, h));
          var cv = document.createElement("canvas"); cv.width = Math.round(w * s); cv.height = Math.round(h * s);
          cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
          cv.toBlob(function (b) { URL.revokeObjectURL(url); resolve(b && b.size < file.size ? { blob: b, type: "image/jpeg", ext: "jpg" } : { blob: file, type: file.type || "image/jpeg", ext: extOf(file, "jpg") }); }, "image/jpeg", 0.86);
        } catch (e) { URL.revokeObjectURL(url); resolve({ blob: file, type: file.type || "image/jpeg", ext: extOf(file, "jpg") }); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve({ blob: file, type: file.type || "image/jpeg", ext: extOf(file, "jpg") }); };
      img.src = url;
    });
  }
  function previewFile(inputId, nameId, previewId) {
    $(inputId).addEventListener("change", function () {
      var f = this.files[0];
      $(nameId).textContent = f ? f.name : (previewId ? "No photo chosen" : "No file chosen");
      if (!previewId) return;
      var p = $(previewId);
      if (f && /^image\//.test(f.type)) { p.src = URL.createObjectURL(f); p.hidden = false; } else { p.hidden = true; }
    });
  }
  previewFile("recFile", "recFileName");
  previewFile("gFile", "gFileName", "gPreview");
  previewFile("verseFile", "verseFileName", "versePreview");
  previewFile("pgFile", "pgFileName", "pgPreview");

  $("uploadBtn").addEventListener("click", async function () {
    var msg = $("recMsg"), name = $("recName").value, chapter = $("recChapter").value.trim(), file = $("recFile").files[0];
    if (needDb(msg)) return;
    if (!name) { msg.textContent = "Choose your name. Not on the list? Join the walk first. · 이름을 골라 주세요."; return; }
    if (!chapter) { msg.textContent = "Type the chapter you read (e.g. Ruth 1). · 읽은 장을 적어 주세요."; return; }
    if (!file) { msg.textContent = "Choose your recording first. · 녹음 파일을 골라 주세요."; return; }
    if (file.size > 50 * 1048576) { msg.textContent = "That file is over 50 MB. Please record just one chapter. · 파일이 너무 커요 (50MB 이하)."; return; }
    var btn = this, bar = $("recProgressBar");
    btn.disabled = true; $("recProgress").hidden = false; bar.style.width = "0%"; msg.textContent = "Uploading… please keep this page open. · 올리는 중…";
    var day = todayKey(), path = "recordings/" + day + "/" + uid() + "." + extOf(file, "m4a");
    var type = file.type || "application/octet-stream";
    try {
      await uploadWithProgress(path, file, type, function (p) { bar.style.width = Math.round(p * 100) + "%"; });
      var res = await sb.from("osd_recordings").insert({ name: name, chapter: chapter, day: day, path: path, mime: type, size: file.size });
      if (res.error) throw res.error;
      await checkIn(name);
      store("osd_name", name);
      msg.textContent = "Uploaded ✓ — your step for today is logged. Thank you, " + name + "! · 올렸어요! 오늘 체크인 완료.";
      $("recFile").value = ""; $("recFileName").textContent = "No file chosen";
      await refresh();
    } catch (e) { console.error(e); msg.textContent = friendlyError(e); }
    finally { btn.disabled = false; setTimeout(function () { $("recProgress").hidden = true; }, 1200); }
  });

  $("gBtn").addEventListener("click", async function () {
    var msg = $("gMsg"), name = $("gName").value, ref = $("gRef").value.trim(), note = $("gNote").value.trim(), file = $("gFile").files[0];
    if (needDb(msg)) return;
    if (!name) { msg.textContent = "Choose your name. Not on the list? Join the walk first. · 이름을 골라 주세요."; return; }
    if (!ref) { msg.textContent = "Type the verse (e.g. Ruth 1:16). · 말씀 구절을 적어 주세요."; return; }
    if (!file) { msg.textContent = "Choose a photo first. · 사진을 골라 주세요."; return; }
    var btn = this; btn.disabled = true; msg.textContent = "Sharing… · 올리는 중…";
    try {
      var img = await shrinkImage(file), day = todayKey(), path = "gallery/" + day + "/" + uid() + "." + img.ext;
      await uploadWithProgress(path, img.blob, img.type);
      var res = await sb.from("osd_gallery").insert({ name: name, ref: ref, note: note || null, day: day, path: path, size: img.blob.size });
      if (res.error) throw res.error;
      store("osd_name", name);
      msg.textContent = "Shared ✓ Thank you! · 올렸어요!";
      $("gRef").value = ""; $("gNote").value = ""; $("gFile").value = ""; $("gFileName").textContent = "No photo chosen"; $("gPreview").hidden = true;
      await refresh();
    } catch (e) { console.error(e); msg.textContent = friendlyError(e); }
    finally { btn.disabled = false; }
  });

  /* ---------- owner: sign in ---------- */
  $("ownerLink").addEventListener("click", async function () {
    if (!sb) { toast("The database isn't connected yet."); return; }
    if (state.session) { await sb.auth.signOut(); return; }
    $("loginModal").hidden = false; $("loginEmail").focus();
  });
  $("loginCancel").addEventListener("click", function () { $("loginModal").hidden = true; });
  $("loginForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var msg = $("loginMsg"); msg.textContent = "Signing in…";
    var res = await sb.auth.signInWithPassword({ email: $("loginEmail").value.trim(), password: $("loginPass").value });
    if (res.error) { msg.textContent = "Couldn't sign in: " + res.error.message; return; }
    msg.textContent = ""; $("loginPass").value = ""; $("loginModal").hidden = true;
  });
  $("ownerOut").addEventListener("click", function () { if (sb) sb.auth.signOut(); });

  async function applySession(session) {
    state.session = session || null;
    state.owner = false;
    if (session) {
      try { var r = await sb.rpc("osd_is_owner"); state.owner = r.data === true; } catch (e) { state.owner = false; }
      if (!state.owner) toast("Signed in, but " + session.user.email + " isn't on the owner list for One Step Daily.");
    }
    $("ownerBar").hidden = !state.owner;
    $("ownerEmail").textContent = state.owner ? session.user.email : "";
    $("versePanel").hidden = !state.owner;
    $("storage").hidden = true;
    $("ownerLink").textContent = session ? "Sign out" : "Owner sign-in";
    await refresh();
    if (state.owner) cleanupOld().then(function (n) { if (n) { toast("Cleared " + n + " file(s) older than 7 days."); refresh(); } });
  }

  /* ---------- owner: 7-day cleanup ---------- */
  async function cleanupOld() {
    var cut = cutoffKey(), cleared = 0;
    var tables = ["osd_recordings", "osd_gallery", "osd_verses", "osd_pages"];
    for (var i = 0; i < tables.length; i++) {
      try {
        var res = await sb.from(tables[i]).select(tables[i] === "osd_pages" ? "id,path" : "id,path,url").eq("removed", false).lt("day", cut).limit(500);
        var rows = (res.data || []).filter(function (r) { return r.path || r.url; });
        if (!rows.length) continue;
        var paths = rows.filter(function (r) { return r.path; }).map(function (r) { return r.path; });
        if (paths.length) { var rm = await sb.storage.from(C.BUCKET).remove(paths); if (rm.error) throw rm.error; }
        var up = await sb.from(tables[i]).update({ removed: true }).in("id", rows.map(function (r) { return r.id; }));
        if (up.error) throw up.error;
        cleared += rows.length;
      } catch (e) { console.error("cleanup", tables[i], e); }
    }
    return cleared;
  }

  /* ---------- owner: remove / edit ---------- */
  document.addEventListener("click", async function (e) {
    var b = e.target.closest(".owner-x[data-kind]");
    if (!b || !state.owner) return;
    var kind = b.getAttribute("data-kind"), id = +b.getAttribute("data-id");
    var table = kind === "rec" ? "osd_recordings" : kind === "gal" ? "osd_gallery" : kind === "page" ? "osd_pages" : "osd_verses";
    var list = kind === "rec" ? state.recordings : kind === "gal" ? state.gallery : kind === "page" ? (state.pages || []) : state.verses;
    var row = list.filter(function (r) { return r.id === id; })[0];
    if (!row || !confirm("Remove this " + (kind === "rec" ? "recording" : kind === "gal" || kind === "page" ? "photo" : "verse") + "?")) return;
    try {
      if (row.path) await sb.storage.from(C.BUCKET).remove([row.path]);
      var res = kind === "verse" ? await sb.from(table).delete().eq("id", id) : await sb.from(table).update({ removed: true }).eq("id", id);
      if (res.error) throw res.error;
      toast("Removed."); await refresh();
    } catch (err) { toast(friendlyError(err)); }
  });

  var editingVerse = null;
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-edit]");
    if (!b || !state.owner) return;
    var id = +b.getAttribute("data-edit");
    var v = state.verses.filter(function (r) { return r.id === id; })[0];
    if (!v) return;
    editingVerse = v;
    $("versePanelTitle").textContent = "Edit verse — " + fmtDay(v.day);
    $("verseRef").value = v.ref || ""; $("verseText").value = v.body || "";
    $("verseBtn").textContent = "Save changes"; $("verseCancel").hidden = false;
    $("verseFileName").textContent = "Keep current photo (or choose a new one)";
    $("versePanel").scrollIntoView({ behavior: "smooth", block: "center" });
  });
  function resetVersePanel() {
    editingVerse = null;
    $("versePanelTitle").textContent = "Add today's verse";
    $("verseRef").value = ""; $("verseText").value = ""; $("verseFile").value = "";
    $("verseFileName").textContent = "No photo chosen"; $("versePreview").hidden = true;
    $("verseBtn").textContent = "Post verse"; $("verseCancel").hidden = true;
  }
  $("verseCancel").addEventListener("click", function () { resetVersePanel(); $("verseMsg").textContent = ""; });
  $("verseBtn").addEventListener("click", async function () {
    var msg = $("verseMsg"), ref = $("verseRef").value.trim(), body = $("verseText").value.trim(), file = $("verseFile").files[0];
    if (!state.owner) return;
    if (!ref) { msg.textContent = "Add the verse reference."; return; }
    if (!editingVerse && !file) { msg.textContent = "Choose the photo of your handwritten verse."; return; }
    var btn = this; btn.disabled = true; msg.textContent = "Saving…";
    try {
      var patch = { ref: ref, body: body || null }, oldPath = null;
      if (file) {
        var img = await shrinkImage(file), path = "verses/" + todayKey() + "/" + uid() + "." + img.ext;
        await uploadWithProgress(path, img.blob, img.type);
        patch.path = path; patch.url = null; patch.size = img.blob.size; patch.removed = false;
        if (editingVerse) oldPath = editingVerse.path;
      }
      var res;
      if (editingVerse) res = await sb.from("osd_verses").update(patch).eq("id", editingVerse.id);
      else { patch.day = todayKey(); res = await sb.from("osd_verses").insert(patch); }
      if (res.error) throw res.error;
      if (oldPath) sb.storage.from(C.BUCKET).remove([oldPath]);
      msg.textContent = editingVerse ? "Saved ✓" : "Posted ✓ — today's verse is live.";
      resetVersePanel();
      await refresh();
      $("verse").scrollIntoView({ behavior: "smooth" });
    } catch (e) { console.error(e); msg.textContent = friendlyError(e); }
    finally { btn.disabled = false; }
  });

  /* ---------- start ---------- */
  renderToday();
  if (!sb) {
    $("setupBanner").hidden = false;
    ["rosterList", "recFeed"].forEach(function (id) { $(id).innerHTML = '<li class="empty">Not connected yet.</li>'; });
    $("verseFeature").innerHTML = '<div class="verse-empty">Not connected yet.</div>';
    $("gWall").innerHTML = '<div class="g-empty">Not connected yet.</div>';
    return;
  }
  var started = false;
  sb.auth.onAuthStateChange(function (event, session) {
    if (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "SIGNED_OUT") {
      if (event === "SIGNED_IN" && started && state.session && session && state.session.user.id === session.user.id) return;
      started = true;
      setTimeout(function () { applySession(session); }, 0);
    }
  });
})();
