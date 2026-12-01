// Small helpers for the back office. Every page also works without this file.

// Ask before a button with data-confirm does its job.
document.addEventListener("submit", (event) => {
  const button = event.submitter;
  const message = (button && button.dataset.confirm) || event.target.dataset.confirm;
  if (message && !window.confirm(message)) event.preventDefault();
});
