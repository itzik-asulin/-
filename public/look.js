// בוחר את קובץ העיצוב (חדש או קודם) עוד לפני שהדף מצויר, כדי שלא יהבהב העיצוב הלא נכון.
// הבחירה עצמה נעשית בחלון ההגדרות באתר.
(function () {
  try {
    if (localStorage.getItem('kcLook') !== 'classic') return;
    var link = document.getElementById('cssMain'), root = document.documentElement;
    if (!link) return;
    root.setAttribute('data-look', 'classic');
    root.style.visibility = 'hidden';
    var show = function () { root.style.visibility = ''; };
    link.addEventListener('load', show);
    link.addEventListener('error', show);
    setTimeout(show, 3000);
    link.href = '/classic.css';
  } catch (e) {}
})();
