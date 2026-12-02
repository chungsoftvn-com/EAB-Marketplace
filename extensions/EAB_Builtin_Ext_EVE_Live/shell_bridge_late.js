(function () {
  function normaliseLegacyShell() {
    $('.app-row').each(function () {
      var $row = $(this);
      $row.addClass('app-main');
      var $left = $row.find('> .left-col').eq(0);
      var $mid = $row.find('> .mid-col').eq(0);
      var $right = $row.find('> .right-col').eq(0);
      if ($left.length) $left.addClass('left-panel');
      if ($mid.length) $mid.addClass('mid-panel overflow-y-auto');
      if ($right.length) $right.addClass('right-panel overflow-y-auto');
    });
  }
  function syncQueueChrome() {
    $('.app-row').each(function () {
      var $row = $(this);
      var $list = $row.find('#asset-entries');
      if (!$list.length) return;
      var n = $list.find('.asset-entry').length;
      $row.find('#asset-count').text(String(n));
      $row.find('#asset-empty').toggleClass('hidden', n > 0);
      $row.find('#btn-clear-assets').toggleClass('hidden', n === 0);
    });
  }
  window.eabSyncQueueChrome = syncQueueChrome;
  window.eabChromeBeforeInit = function () {
    normaliseLegacyShell();
    syncQueueChrome();
  };
})();
