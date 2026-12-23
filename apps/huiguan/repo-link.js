(function () {
  'use strict';
  // The link works with no script, no GitHub access and no account.
  var links = document.querySelectorAll('a[data-repo]');
  if (!links.length) return;
  fetch('/api/project/github', { credentials: 'omit' })
    .then(function (response) { return response.ok ? response.json() : {}; })
    .then(function (stats) {
      var stars = stats.stargazers_count;
      if (!Number.isSafeInteger(stars) || stars < 0) return;
      links.forEach(function (link) {
        var label = link.querySelector('.repo-stars');
        if (label) label.textContent = '★ ' + stars.toLocaleString('zh-CN');
        link.setAttribute('aria-label', '在 GitHub 打开众生之门仓库，' + stars + ' 颗星，新窗口打开');
        link.title = '在 GitHub 查看项目或点 Star';
      });
      var forks = document.querySelector('[data-forks]');
      if (forks && Number.isSafeInteger(stats.forks_count) && stats.forks_count >= 0) {
        forks.textContent = stats.forks_count.toLocaleString('zh-CN') + ' Forks';
      }
    }).catch(function () { /* Keep the static links when offline. */ });
})();
