// Product form: show the price fields that fit the chosen kind.
(function () {
  var kind = document.getElementById('kind');
  if (!kind) return;
  function update() {
    var ware = kind.value === kind.getAttribute('data-ware');
    document.getElementById('ware-fields').classList.toggle('off', !ware);
    document.getElementById('tea-fields').classList.toggle('off', ware);
  }
  kind.addEventListener('change', update);
  update();
})();
