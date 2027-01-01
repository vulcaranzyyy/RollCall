// An ordinary script, so that it also runs on a phone too old for the app itself. Without it such a phone shows an empty page.
window.addEventListener('load', function () {
  if (window.isAppRunning) return;
  document.getElementById('app').innerHTML = '<main class="screen one"><div class="say"><h1>Tidak bisa dibuka</h1><p>Muat ulang. Kalau masih begini, perbarui HP atau pakai HP lain.</p></div></main>';
});
