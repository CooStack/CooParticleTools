const editorTarget = document.body.dataset.editorRedirect;
const destination = new URL(editorTarget || '../workbench', window.location.href);
if (editorTarget) {
  destination.search = window.location.search;
  destination.hash = window.location.hash;
}
window.location.replace(destination.toString());
