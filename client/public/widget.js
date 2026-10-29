// noEffortLabs website widget.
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
    '<span style="width:18px;height:18px;border-radius:50%;background:conic-gradient(#7dd3fc,#a5b4fc,#f0abfc,#fdba74,#7dd3fc)"></span><span>' + label + "</span>";
  btn.style.cssText =
    "position:fixed;right:20px;bottom:20px;z-index:2147483646;display:flex;align-items:center;gap:8px;padding:12px 18px;border:0;border-radius:999px;background:#0A0A0A;color:#fff;font:600 16px system-ui,sans-serif;box-shadow:0 8px 24px rgba(30,27,75,.3);cursor:pointer";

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
