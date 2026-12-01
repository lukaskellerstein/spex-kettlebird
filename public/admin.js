// Small helpers for the back office. Every page also works without this file.

// Ask before a button with data-confirm does its job.
document.addEventListener("submit", (event) => {
  const button = event.submitter;
  const message = (button && button.dataset.confirm) || event.target.dataset.confirm;
  if (message && !window.confirm(message)) event.preventDefault();
});

// Product form: show only the price fields that fit the chosen kind.
const kind = document.getElementById("kind");
if (kind) {
  const update = () => {
    const sized = kind.selectedOptions[0]?.dataset.sized === "1";
    for (const fs of document.querySelectorAll("fieldset[data-for]")) {
      fs.hidden = (fs.dataset.for === "sized") !== sized;
    }
  };
  kind.addEventListener("change", update);
  update();
}
