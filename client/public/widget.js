// VoiceForge Bharat website widget.
// <script src="https://YOUR-APP/widget.js" data-agent="SLUG" async></script>
(function () {
  var s = document.currentScript;
  var slug = s && s.getAttribute("data-agent");
  if (!slug) return;
  var origin = new URL(s.src).origin;
  var label = s.getAttribute("data-label") || "Talk to us";

  var btn = document.createElement("button");
  btn.type = "button";
  btn.setAttribute("aria-label", label);
  btn.innerHTML =
    '<svg width="22" height="22" viewBox="-32 -32 64 64" aria-hidden="true"><g fill="#F59E0B">' +
    [0, 60, 120, 180, 240, 300].map(function (r) { return '<ellipse rx="7" ry="15" transform="rotate(' + r + ') translate(0 -13)"/>'; }).join("") +
    '</g><circle r="9" fill="#fff"/></svg><span>' + label + "</span>";
  btn.style.cssText =
    "position:fixed;right:20px;bottom:20px;z-index:2147483646;display:flex;align-items:center;gap:8px;padding:12px 18px;border:0;border-radius:999px;background:#1E1B4B;color:#fff;font:600 16px system-ui,sans-serif;box-shadow:0 8px 24px rgba(30,27,75,.3);cursor:pointer";

  var frame = null;
  btn.onclick = function () {
    if (frame) {
      frame.remove();
      frame = null;
      return;
    }
    frame = document.createElement("iframe");
    frame.src = origin + "/widget/" + encodeURIComponent(slug);
    frame.allow = "microphone";
    frame.title = label;
    frame.style.cssText =
      "position:fixed;right:20px;bottom:80px;z-index:2147483647;width:min(360px,calc(100vw - 40px));height:min(520px,calc(100vh - 120px));border:1px solid #e3e1f0;border-radius:18px;background:#fff;box-shadow:0 16px 40px rgba(30,27,75,.25)";
    document.body.appendChild(frame);
  };
  document.body.appendChild(btn);
})();
