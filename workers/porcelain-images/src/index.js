import { createApp } from "./app.js";
import adminCss from "../public/admin.css" with { type: "text" };
import adminJs from "../public/admin.js" with { type: "text" };
import logicJs from "../public/logic.js" with { type: "text" };
import adminHtml from "../public/index.html" with { type: "text" };
import fontBytes from "../fonts/wqy-subset.ttf" with { type: "bytes" };

const type = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
};

export default createApp({
  fontBytes,
  assets: {
    "/": { body: adminHtml, type: type.html },
    "/admin.css": { body: adminCss, type: type.css },
    "/admin.js": { body: adminJs, type: type.js },
    "/logic.js": { body: logicJs, type: type.js },
  },
});
