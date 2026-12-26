/**
 * dsh-custom-background — browser half.
 *
 * The image lives in IndexedDB, appearance settings live in localStorage.
 * Two fixed layers are inserted at the front of <body>: one paints the image,
 * the next dims and blurs it. The app's own surfaces are made transparent via
 * the two background tokens, so the image is visible through the whole window.
 * An optional Apple-style "glass" mode gives the sidebar, conversation column,
 * composer, dialogs, menus and buttons frosted translucent surfaces.
 *
 * Version 0.5.0 restored the custom background-image feature after the 0.4.0
 * glass-only release. Since then the plugin gained per-surface glass controls,
 * image-aware text color for the clear conversation column, right sidebar and
 * account label, and surface-aware text colors for components with their own
 * backgrounds. Inline code chips and right-sidebar start-page entry cards are
 * frosted glass too; outgoing message bubbles and attachment cards are truly
 * translucent glass layers. A semi-transparent text outline (auto black/white,
 * opposite the text fill) applies only to assistant replies in the chat and to
 * text in the left and right sidebars; it can be adjusted from 0% to 100%. The
 * right sidebar's labels and nested text all follow the selected tone, with its
 * cards and glass surfaces re-tinted to the opposite dark/light shade so the
 * text stays legible; the left sidebar keeps the theme's glass and text colors.
 * Presented file cards in assistant messages use the same glass treatment as
 * message attachments.
 */

window.__ModuleLoader__.load({
  id: "dsh-custom-background",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;

    const React = require("react");
    const h = React.createElement;
    const { useEffect, useRef, useState } = React;

    const PLUGIN_ID = "dsh-custom-background";
    const SETTINGS_KEY = "dsh-custom-background:settings";
    const DB_NAME = "dsh-custom-background";
    const STORE_NAME = "images";
    const IMAGE_KEY = "current";
    const MAX_FILE_BYTES = 64 * 1024 * 1024;
    const SETTINGS_VERSION = 9;
    const GLASS_SURFACE_DEFAULTS = Object.freeze({
      sidebar: true,
      center: false,
      rightbar: true,
      composer: true,
      dialog: true,
      bubble: true,
      menu: true,
      button: true
    });
    const DEFAULT_SETTINGS = {
      enabled: true,
      dim: 0,
      blur: 0,
      fit: "cover",
      posX: 50,
      posY: 50,
      glass: true,
      glassBlur: 20,
      glassOpacity: 40,
      glassRadius: 16,
      glassSurfaces: { ...GLASS_SURFACE_DEFAULTS },
      textTone: "auto",
      textOutline: 50,
      version: SETTINGS_VERSION
    };

    /**
     * 玻璃风格选项。
     * 风格本身不写进 localStorage：它由 DSH 的 theme 服务（设置 → 通用设置 → 外观）
     * 负责持久化，这里只负责把按钮映射到 system / light / dark，以及玻璃开关 off。
     */
    const GLASS_STYLE_OPTIONS = [
      {
        id: "system",
        label: "自动",
        title: "跟随系统外观（与「通用设置 → 外观」保持一致）"
      },
      {
        id: "light",
        label: "明亮玻璃",
        title: "切换界面为浅色，并使用明亮玻璃"
      },
      {
        id: "dark",
        label: "深色玻璃",
        title: "切换界面为深色，并使用深色玻璃"
      },
      {
        id: "off",
        label: "关闭",
        title: "收起界面毛玻璃，保留背景图和其他参数"
      }
    ];

    /** 「毛玻璃范围」里展示的区域分组。 */
    const GLASS_SURFACE_GROUPS = [
      {
        id: "panels",
        title: "大面板",
        items: [
          { id: "sidebar", label: "侧栏" },
          { id: "center", label: "对话区" },
          { id: "rightbar", label: "右侧栏" }
        ]
      },
      {
        id: "elements",
        title: "界面元素",
        items: [
          { id: "composer", label: "输入框" },
          { id: "dialog", label: "弹窗 / 设置" },
          { id: "bubble", label: "发出的消息" },
          { id: "menu", label: "菜单" },
          { id: "button", label: "按钮" }
        ]
      }
    ];

    const clamp = (value, min, max) => (value < min ? min : value > max ? max : value);
    const numberOr = (value, fallback) =>
      typeof value === "number" && Number.isFinite(value) ? value : fallback;

    /** 「背景上文字颜色」的选项。自动模式只看背景图明暗，不看当前玻璃风格。 */
    const TEXT_TONE_OPTIONS = [
      { id: "auto", label: "自动（按背景）" },
      { id: "theme", label: "跟随主题" },
      { id: "light", label: "浅色字" },
      { id: "dark", label: "深色字" }
    ];

    function normalizeTextTone(value) {
      return TEXT_TONE_OPTIONS.some((option) => option.id === value) ? value : "auto";
    }

    function normalizeGlassSurfaces(value) {
      const input = value && typeof value === "object" ? value : {};
      const result = {};
      for (const key of Object.keys(GLASS_SURFACE_DEFAULTS)) {
        result[key] =
          typeof input[key] === "boolean" ? input[key] : GLASS_SURFACE_DEFAULTS[key];
      }
      return result;
    }

    function normalizeSettings(raw) {
      const input = raw && typeof raw === "object" ? raw : {};
      return {
        enabled: input.enabled !== false,
        dim: clamp(Math.round(numberOr(input.dim, DEFAULT_SETTINGS.dim)), 0, 85),
        blur: clamp(Math.round(numberOr(input.blur, DEFAULT_SETTINGS.blur)), 0, 24),
        fit: input.fit === "contain" ? "contain" : "cover",
        posX: clamp(Math.round(numberOr(input.posX, DEFAULT_SETTINGS.posX)), 0, 100),
        posY: clamp(Math.round(numberOr(input.posY, DEFAULT_SETTINGS.posY)), 0, 100),
        glass: input.glass !== false,
        glassBlur: clamp(
          Math.round(numberOr(input.glassBlur, DEFAULT_SETTINGS.glassBlur)),
          0,
          50
        ),
        glassOpacity: clamp(
          Math.round(numberOr(input.glassOpacity, DEFAULT_SETTINGS.glassOpacity)),
          0,
          85
        ),
        glassRadius: clamp(
          Math.round(numberOr(input.glassRadius, DEFAULT_SETTINGS.glassRadius)),
          0,
          32
        ),
        glassSurfaces: normalizeGlassSurfaces(input.glassSurfaces),
        textTone: normalizeTextTone(input.textTone),
        textOutline: clamp(
          Math.round(numberOr(input.textOutline, DEFAULT_SETTINGS.textOutline)),
          0,
          100
        ),
        version: numberOr(input.version, DEFAULT_SETTINGS.version)
      };
    }

    function loadSettings() {
      try {
        const rawText = localStorage.getItem(SETTINGS_KEY);
        if (rawText === null) return normalizeSettings(null);
        const raw = JSON.parse(rawText);
        const settings = normalizeSettings(raw);
        const rawVersion =
          raw && typeof raw === "object" && Number.isFinite(Number(raw.version))
            ? Number(raw.version)
            : 0;
        if (rawVersion < SETTINGS_VERSION) {
          // v4 曾移除背景图字段，normalizeSettings 会为新补上的字段使用
          // “清晰背景”默认值（遮罩 0、背景模糊 0）；v3 及更早版本保留
          // 用户原先选好的背景位置、遮罩、模糊和玻璃参数。
          // v6 新增「毛玻璃范围」，默认只让「对话区」大面板不套毛玻璃；
          // v7 的文字阴影在 v8 改为按背景明暗自动换文字颜色，v9 新增半透明文字描边。
          settings.version = SETTINGS_VERSION;
          saveSettings(settings);
        }
        return settings;
      } catch {
        return normalizeSettings(null);
      }
    }

    function saveSettings(snapshot) {
      try {
        localStorage.setItem(
          SETTINGS_KEY,
          JSON.stringify({
            enabled: snapshot.enabled,
            dim: snapshot.dim,
            blur: snapshot.blur,
            fit: snapshot.fit,
            posX: snapshot.posX,
            posY: snapshot.posY,
            glass: snapshot.glass,
            glassBlur: snapshot.glassBlur,
            glassOpacity: snapshot.glassOpacity,
            glassRadius: snapshot.glassRadius,
            glassSurfaces: snapshot.glassSurfaces,
            textTone: snapshot.textTone,
            textOutline: snapshot.textOutline,
            version: SETTINGS_VERSION
          })
        );
      } catch {
        // localStorage may be unavailable or full; the live state still works.
      }
    }

    // ---------- IndexedDB ----------

    let dbPromise = null;

    function openDb() {
      if (dbPromise !== null) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
          reject(new Error("当前环境不支持 IndexedDB，无法保存背景图片。"));
          return;
        }
        let request;
        try {
          request = indexedDB.open(DB_NAME, 2);
        } catch (error) {
          reject(error);
          return;
        }
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: "id" });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("IndexedDB 打开失败"));
      });
      dbPromise.catch(() => {
        dbPromise = null;
      });
      return dbPromise;
    }

    async function getImageRecord() {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const request = tx.objectStore(STORE_NAME).get(IMAGE_KEY);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error || new Error("读取背景图片失败"));
        tx.onabort = () => reject(tx.error || new Error("读取背景图片失败"));
      });
    }

    async function putImageRecord(record) {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("保存背景图片失败"));
        tx.onabort = () => reject(tx.error || new Error("保存背景图片失败"));
        tx.objectStore(STORE_NAME).put(record);
      });
    }

    async function deleteImageRecord() {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("删除背景图片失败"));
        tx.onabort = () => reject(tx.error || new Error("删除背景图片失败"));
        tx.objectStore(STORE_NAME).delete(IMAGE_KEY);
      });
    }

    function readImageInfo(blob) {
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const image = new Image();
        image.onload = () => {
          const width = image.naturalWidth || image.width;
          const height = image.naturalHeight || image.height;
          if (!width || !height) {
            URL.revokeObjectURL(url);
            reject(new Error("图片尺寸无效，请换一张图片。"));
            return;
          }
          let imageTone = null;
          try {
            // 只取画面中心区域判断，因为对话文字主要落在中间。
            const sampleSize = 64;
            const canvas = document.createElement("canvas");
            canvas.width = sampleSize;
            canvas.height = sampleSize;
            const context = canvas.getContext("2d", { willReadFrequently: true });
            if (context) {
              const cropWidth = Math.max(1, width * 0.6);
              const cropHeight = Math.max(1, height * 0.6);
              context.drawImage(
                image,
                (width - cropWidth) / 2,
                (height - cropHeight) / 2,
                cropWidth,
                cropHeight,
                0,
                0,
                sampleSize,
                sampleSize
              );
              const pixels = context.getImageData(0, 0, sampleSize, sampleSize).data;
              let sum = 0;
              let weight = 0;
              for (let i = 0; i < pixels.length; i += 4) {
                const alpha = pixels[i + 3] / 255;
                if (alpha <= 0.05) continue;
                const brightness =
                  (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) /
                  255;
                sum += brightness * alpha;
                weight += alpha;
              }
              if (weight > 0) {
                imageTone = sum / weight < 0.5 ? "light" : "dark";
              }
            }
          } catch {
            imageTone = null;
          }
          URL.revokeObjectURL(url);
          resolve({ width, height, imageTone });
        };
        image.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("无法读取这张图片，请换一张 PNG、JPG、WebP、GIF 或 AVIF 图片。"));
        };
        image.src = url;
      });
    }

    function formatBytes(value) {
      if (!Number.isFinite(value) || value <= 0) return "";
      if (value < 1024) return `${value} B`;
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
      return `${(value / 1024 / 1024).toFixed(1)} MB`;
    }

    function messageOf(error) {
      if (error && typeof error.message === "string" && error.message.length > 0) {
        return error.message;
      }
      return String(error);
    }

    // ---------- Adaptive text surfaces ----------

    const TONE_SURFACE_MARK = "data-dsh-cbg-tone-surface";

    function colorAlpha(value) {
      if (typeof value !== "string") return 0;
      const color = value.trim().toLowerCase();
      if (color === "" || color === "transparent") return 0;
      const rgb = color.match(/^rgba?\(([^)]+)\)$/);
      if (rgb) {
        const parts = rgb[1].split(/[\s,/]+/).filter(Boolean);
        if (parts.length < 4) return 1;
        const alpha = parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
        return Number.isFinite(alpha) ? alpha : 0;
      }
      return 1;
    }

    function elementHasPaintedSurface(el, view) {
      const style = view.getComputedStyle(el);
      if (!style || style.display === "contents" || style.display === "none") return false;
      if (style.backgroundImage && style.backgroundImage !== "none") return true;
      if (
        (style.backdropFilter && style.backdropFilter !== "none") ||
        (style.webkitBackdropFilter && style.webkitBackdropFilter !== "none")
      ) {
        return true;
      }
      return colorAlpha(style.backgroundColor) >= 0.15;
    }

    function scanToneSurfaceRoot(root, view, descendIntoSurfaces = false) {
      const stack = [];
      for (let i = root.children.length - 1; i >= 0; i--) stack.push(root.children[i]);
      while (stack.length > 0) {
        const el = stack.pop();
        if (!el || el.nodeType !== 1) continue;
        if (el.namespaceURI !== "http://www.w3.org/1999/xhtml") continue;
        const tag = el.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEMPLATE") {
          continue;
        }
        if (elementHasPaintedSurface(el, view)) {
          el.setAttribute(TONE_SURFACE_MARK, "1");
          if (!descendIntoSurfaces) continue;
        }
        for (let i = el.children.length - 1; i >= 0; i--) stack.push(el.children[i]);
      }
    }

    /**
     * Text that sits on the wallpaper gets the selected tone. Components in the
     * conversation column that paint their own panel/card/chip background keep
     * the theme's own label colors instead; otherwise a light tone would turn
     * light-theme chips and cards into white text on white. The right sidebar
     * is handled separately: its labels follow the tone and its surfaces are
     * re-tinted to the opposite dark/light shade. The left sidebar stays on the
     * theme's own glass and text colors.
     */
    function syncToneSurfaceMarks() {
      if (typeof document === "undefined") return;
      const body = document.body;
      if (!body) return;
      for (const el of document.querySelectorAll(`[${TONE_SURFACE_MARK}]`)) {
        el.removeAttribute(TONE_SURFACE_MARK);
      }
      if (
        body.getAttribute("data-dsh-cbg-image") !== "on" ||
        !body.getAttribute("data-dsh-cbg-text-tone")
      ) {
        return;
      }
      const glassOn = body.getAttribute("data-dsh-cbg-glass") === "on";
      const surfaces = new Set(
        (body.getAttribute("data-dsh-cbg-glass-surfaces") || "")
          .split(/\s+/)
          .filter(Boolean)
      );
      const clearPane = (key) => !glassOn || !surfaces.has(key);
      const view = document.defaultView;
      if (!view) return;
      if (clearPane("center")) {
        const center = document.querySelector('[class$="_centerCol"]');
        if (center) scanToneSurfaceRoot(center, view);
      }
      // The rightbar always gets the current text tone (its cards/panels are
      // re-tinted dark/light to match), whether its pane glass is on or off.
      // Descend into marked surfaces too so nested white cards (for example a
      // code-block banner inside a code card) are re-tinted as well.
      const rightbar = document.querySelector('[class$="_rightbarCol"]');
      if (rightbar) scanToneSurfaceRoot(rightbar, view, true);
    }

    // ---------- Styles ----------

    const CSS = `
body[data-dsh-bg="on"] {
  --dsw-alias-bg-base: transparent !important;
  --dsw-specific-sidebar-fill: transparent !important;
  --dsw-alias-label-secondary: color-mix(in srgb, var(--dsw-alias-label-primary) 86%, transparent) !important;
  --dsw-alias-label-tertiary: color-mix(in srgb, var(--dsw-alias-label-primary) 72%, transparent) !important;
  --dsw-alias-label-caption: color-mix(in srgb, var(--dsw-alias-label-primary) 58%, transparent) !important;
  --dsh-theme-label-primary: var(--dsw-alias-label-primary);
  --dsh-theme-label-secondary: var(--dsw-alias-label-secondary);
  --dsh-theme-label-tertiary: var(--dsw-alias-label-tertiary);
  --dsh-theme-label-caption: var(--dsw-alias-label-caption);
  --dsh-theme-outline-rgb: 0, 0, 0;
  --dsh-outline-rgb: 0, 0, 0;
  background-color: #0f1115 !important;
  isolation: isolate;
}
body[data-dsh-bg="on"]:not([data-ds-dark-theme]) {
  --dsh-theme-outline-rgb: 255, 255, 255;
  --dsh-outline-rgb: 255, 255, 255;
  background-color: #f3f4f6 !important;
}
body[data-dsh-cbg-text-tone="light"] {
  --dsh-auto-label-primary: var(--dsw-static-neutral-bluish-50);
  --dsh-auto-label-inverted: var(--dsw-static-neutral-bluish-1000);
  --dsh-auto-outline-rgb: 0, 0, 0;
  --dsh-tone-surface-rgb: 22, 22, 24;
  --dsh-tone-surface-alpha: 0.55;
  --dsh-tone-surface-border: rgba(255, 255, 255, 0.12);
  --dsh-tone-surface-highlight: rgba(255, 255, 255, 0.08);
  --dsh-tone-surface-shadow: rgba(0, 0, 0, 0.28);
}
body[data-dsh-cbg-text-tone="dark"] {
  --dsh-auto-label-primary: var(--dsw-static-neutral-bluish-1000);
  --dsh-auto-label-inverted: var(--dsw-static-neutral-bluish-50);
  --dsh-auto-outline-rgb: 255, 255, 255;
  --dsh-tone-surface-rgb: 248, 248, 250;
  --dsh-tone-surface-alpha: 0.68;
  --dsh-tone-surface-border: rgba(0, 0, 0, 0.1);
  --dsh-tone-surface-highlight: rgba(255, 255, 255, 0.6);
  --dsh-tone-surface-shadow: rgba(0, 0, 0, 0.1);
}
body[data-dsh-cbg-image="on"] {
  -webkit-text-stroke-color: rgba(var(--dsh-outline-rgb), var(--dsh-text-outline-alpha, 0.5));
  paint-order: stroke fill;
}
body[data-dsh-cbg-image="on"] [data-chat-flow-kind="assistant-step"],
body[data-dsh-cbg-image="on"] [data-chat-flow-kind="assistant"],
body[data-dsh-cbg-image="on"] [class$="_sidebarCol"],
body[data-dsh-cbg-image="on"] [class$="_rightbarCol"] {
  -webkit-text-stroke-width: 1px;
}
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone]:not([data-dsh-cbg-glass-surfaces~="center"]) [class$="_centerCol"],
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone]:not([data-dsh-cbg-glass-surfaces~="rightbar"]) [class$="_rightbarCol"] {
  --dsw-alias-label-primary: var(--dsh-auto-label-primary) !important;
  --dsw-alias-label-secondary: color-mix(in srgb, var(--dsh-auto-label-primary) 86%, transparent) !important;
  --dsw-alias-label-tertiary: color-mix(in srgb, var(--dsh-auto-label-primary) 72%, transparent) !important;
  --dsw-alias-label-caption: color-mix(in srgb, var(--dsh-auto-label-primary) 58%, transparent) !important;
  --dsh-outline-rgb: var(--dsh-auto-outline-rgb);
  -webkit-text-stroke-color: rgba(var(--dsh-auto-outline-rgb), var(--dsh-text-outline-alpha, 0.5));
}
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [data-composer-card],
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [class$="_bubble"],
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [class$="_fileCard"],
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [class$="_newSession"],
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [role="dialog"][aria-modal="true"],
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [role="alertdialog"],
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [role="menu"],
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [role="listbox"] {
  --dsw-alias-label-primary: var(--dsh-theme-label-primary) !important;
  --dsw-alias-label-secondary: var(--dsh-theme-label-secondary) !important;
  --dsw-alias-label-tertiary: var(--dsh-theme-label-tertiary) !important;
  --dsw-alias-label-caption: var(--dsh-theme-label-caption) !important;
  --dsh-outline-rgb: var(--dsh-theme-outline-rgb);
  -webkit-text-stroke-color: rgba(var(--dsh-theme-outline-rgb), var(--dsh-text-outline-alpha, 0.5));
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="button"] button[class*="_button_"]:not([class*="_primary_"]) {
  --dsw-alias-label-primary: var(--dsh-theme-label-primary) !important;
  --dsw-alias-label-secondary: var(--dsh-theme-label-secondary) !important;
  --dsw-alias-label-tertiary: var(--dsh-theme-label-tertiary) !important;
  --dsw-alias-label-caption: var(--dsh-theme-label-caption) !important;
  --dsh-outline-rgb: var(--dsh-theme-outline-rgb);
  -webkit-text-stroke-color: rgba(var(--dsh-theme-outline-rgb), var(--dsh-text-outline-alpha, 0.5));
}
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone]:not([data-dsh-cbg-glass-surfaces~="sidebar"]) button[data-signed-out],
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone]:not([data-dsh-cbg-glass-surfaces~="sidebar"]) button[aria-label="账号菜单"] {
  --dsw-alias-label-primary: var(--dsh-auto-label-primary) !important;
  --dsw-alias-label-secondary: color-mix(in srgb, var(--dsh-auto-label-primary) 86%, transparent) !important;
  --dsw-alias-label-tertiary: color-mix(in srgb, var(--dsh-auto-label-primary) 72%, transparent) !important;
  --dsw-alias-label-caption: color-mix(in srgb, var(--dsh-auto-label-primary) 58%, transparent) !important;
  --dsh-outline-rgb: var(--dsh-auto-outline-rgb);
  -webkit-text-stroke-color: rgba(var(--dsh-auto-outline-rgb), var(--dsh-text-outline-alpha, 0.5));
}
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [data-dsh-cbg-tone-surface] {
  --dsw-alias-label-primary: var(--dsh-theme-label-primary) !important;
  --dsw-alias-label-secondary: var(--dsh-theme-label-secondary) !important;
  --dsw-alias-label-tertiary: var(--dsh-theme-label-tertiary) !important;
  --dsw-alias-label-caption: var(--dsh-theme-label-caption) !important;
  --dsh-outline-rgb: var(--dsh-theme-outline-rgb);
  -webkit-text-stroke-color: rgba(var(--dsh-theme-outline-rgb), var(--dsh-text-outline-alpha, 0.5));
}
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [data-dsh-cbg-tone-surface]:where(:not(button):not(a):not(input):not(select):not(textarea):not([role="button"]):not([role="link"]):not([role="tab"]):not([role="switch"]):not([role="checkbox"]):not([role="radio"]):not([role="combobox"]):not([role="option"]):not([role="menuitem"])) {
  color: var(--dsh-theme-label-primary) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] :not(pre) > code {
  color: var(--dsh-theme-label-primary) !important;
  --dsh-outline-rgb: var(--dsh-theme-outline-rgb);
  -webkit-text-stroke-color: rgba(var(--dsh-theme-outline-rgb), var(--dsh-text-outline-alpha, 0.5));
}
body[data-dsh-bg="on"] [class$="_frame"],
body[data-dsh-bg="on"] [class$="_sidebarCol"],
body[data-dsh-bg="on"] [class$="_centerCol"],
body[data-dsh-bg="on"] [class$="_rightbarCol"],
body[data-dsh-bg="on"] [class$="_bottomRow"] {
  background: transparent !important;
  border-color: transparent !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] {
  --dsh-glass-rgb: 22, 22, 24;
  --dsh-glass-border: rgba(255, 255, 255, 0.12);
  --dsh-glass-highlight: rgba(255, 255, 255, 0.08);
  --dsh-glass-shadow: rgba(0, 0, 0, 0.28);
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"]:not([data-ds-dark-theme]) {
  --dsh-glass-rgb: 248, 248, 250;
  --dsh-glass-border: rgba(0, 0, 0, 0.1);
  --dsh-glass-highlight: rgba(255, 255, 255, 0.6);
  --dsh-glass-shadow: rgba(0, 0, 0, 0.1);
}

body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="menu"] {
  --dsw-menu-surface-fill: rgba(var(--dsh-glass-rgb), var(--dsh-glass-alpha-strong)) !important;
  --dsw-specific-menu: rgba(var(--dsh-glass-rgb), var(--dsh-glass-alpha-strong)) !important;
  --dsw-menu-backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] [class$="_sidebarCol"],
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] [class$="_centerCol"],
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] [class$="_rightbarCol"] {
  position: relative;
  isolation: isolate;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="sidebar"] [class$="_sidebarCol"]::before,
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="center"] [class$="_centerCol"]::before,
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="rightbar"] [class$="_rightbarCol"]::before {
  content: "";
  position: absolute;
  inset: var(--dsh-glass-inset, 0px);
  z-index: -1;
  box-sizing: border-box;
  pointer-events: none;
  border: 1px solid var(--dsh-glass-border);
  border-radius: var(--dsh-glass-radius, 16px);
  background: rgba(var(--dsh-glass-rgb), var(--dsh-glass-alpha));
  -webkit-backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  box-shadow: 0 18px 55px var(--dsh-glass-shadow), inset 0 1px 0 var(--dsh-glass-highlight);
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] [class$="_bottomRow"] {
  background: rgba(var(--dsh-glass-rgb), var(--dsh-glass-alpha)) !important;
  border-color: var(--dsh-glass-border) !important;
  border-radius: var(--dsh-glass-radius, 16px) !important;
  box-shadow: 0 12px 40px var(--dsh-glass-shadow), inset 0 1px 0 var(--dsh-glass-highlight);
}
/* Windows 桌面版在顶部保留 40px 的窗口标题栏玻璃条；其他平台没有这个伪元素。 */
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] [class$="_frame"]::before {
  background: rgba(var(--dsh-glass-rgb), var(--dsh-glass-alpha-strong)) !important;
  -webkit-backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
}
/* 标题栏下方不要再留一条背景图缝隙：Windows 上面板从标题栏玻璃条正下方开始。 */
html[data-windows-titlebar] body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] [class$="_sidebarCol"]::before,
html[data-windows-titlebar] body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] [class$="_centerCol"]::before,
html[data-windows-titlebar] body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] [class$="_rightbarCol"]::before {
  top: 0 !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="composer"] [data-composer-card] {
  background: transparent !important;
  isolation: isolate;
  border-color: var(--dsh-glass-border) !important;
  border-radius: var(--dsh-glass-radius, 16px) !important;
  box-shadow: 0 14px 45px var(--dsh-glass-shadow) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="composer"] [data-composer-card]::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  border-radius: inherit;
  background: rgba(var(--dsh-glass-rgb), var(--dsh-glass-alpha-strong));
  -webkit-backdrop-filter: blur(calc(var(--dsh-glass-blur) + 6px)) saturate(190%);
  backdrop-filter: blur(calc(var(--dsh-glass-blur) + 6px)) saturate(190%);
  box-shadow: inset 0 0 0 0.5px var(--dsh-glass-border), inset 0 1px 0 var(--dsh-glass-highlight);
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="dialog"] [role="dialog"][aria-modal="true"],
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="dialog"] [role="alertdialog"] {
  background: transparent !important;
  isolation: isolate;
  border-color: var(--dsh-glass-border) !important;
  border-radius: var(--dsh-glass-radius, 16px) !important;
  box-shadow: 0 22px 70px var(--dsh-glass-shadow) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="dialog"] [role="dialog"][aria-modal="true"]::before,
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="dialog"] [role="alertdialog"]::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  border-radius: inherit;
  background: rgba(var(--dsh-glass-rgb), var(--dsh-glass-alpha-strong));
  -webkit-backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  box-shadow: inset 0 0 0 0.5px var(--dsh-glass-border), inset 0 1px 0 var(--dsh-glass-highlight);
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="bubble"] [class$="_bubble"] {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.9)) !important;
  -webkit-backdrop-filter: blur(calc(var(--dsh-glass-blur) + 4px)) saturate(180%);
  backdrop-filter: blur(calc(var(--dsh-glass-blur) + 4px)) saturate(180%);
  box-shadow: inset 0 0 0 0.5px var(--dsh-glass-border), 0 6px 22px var(--dsh-glass-shadow), inset 0 1px 0 var(--dsh-glass-highlight) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="bubble"] [class$="_fileCard"] {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.68)) !important;
  -webkit-backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  border-color: var(--dsh-glass-border) !important;
  box-shadow: inset 0 1px 0 var(--dsh-glass-highlight), 0 6px 20px var(--dsh-glass-shadow) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="bubble"] [data-presented-file] {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.68)) !important;
  -webkit-backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  border-color: var(--dsh-glass-border) !important;
  box-shadow: inset 0 1px 0 var(--dsh-glass-highlight), 0 6px 20px var(--dsh-glass-shadow) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="bubble"] [data-presented-file]:hover {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.78)) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="bubble"] [data-presented-file] > [class$="_fileIcon"] {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.35)) !important;
  -webkit-backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  border-color: var(--dsh-glass-border) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="bubble"] [data-presented-file] [class$="_split"] {
  border-color: var(--dsh-glass-border) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="button"] button[class*="_button_"]:not([class*="_primary_"]) {
  background-color: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.5)) !important;
  border-color: var(--dsh-glass-border) !important;
  box-shadow: inset 0 0 0 0.5px var(--dsh-glass-border), inset 0 1px 0 var(--dsh-glass-highlight) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="rightbar"] [class$="_rightbarCol"] [class$="_entry"] {
  background: rgba(var(--dsh-glass-rgb), var(--dsh-glass-alpha-strong)) !important;
  -webkit-backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  backdrop-filter: blur(var(--dsh-glass-blur)) saturate(180%);
  border-color: var(--dsh-glass-border) !important;
  box-shadow: inset 0 1px 0 var(--dsh-glass-highlight), 0 8px 28px var(--dsh-glass-shadow) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="rightbar"] [class$="_rightbarCol"] [class$="_entry"]:hover {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha-strong) + 0.08)) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] :not(pre) > code {
  background: rgba(var(--dsh-glass-rgb), var(--dsh-glass-alpha-strong)) !important;
  -webkit-backdrop-filter: blur(calc(var(--dsh-glass-blur) + 2px)) saturate(180%);
  backdrop-filter: blur(calc(var(--dsh-glass-blur) + 2px)) saturate(180%);
  border-color: var(--dsh-glass-border) !important;
  box-shadow: inset 0 1px 0 var(--dsh-glass-highlight), 0 3px 10px var(--dsh-glass-shadow) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="button"] button[class*="_button_"]:not([class*="_primary_"]):hover:not(:disabled) {
  background-color: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.72)) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="button"] button[class*="_primary_"] {
  border-color: rgba(255, 255, 255, 0.18) !important;
  box-shadow: inset 0 0 0 0.5px rgba(255, 255, 255, 0.18), 0 6px 20px var(--dsh-glass-shadow), inset 0 1px 0 rgba(255, 255, 255, 0.22) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="button"] [data-composer-card] button:not([class*="_primary_"]) {
  background-color: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.42)) !important;
  border-color: var(--dsh-glass-border) !important;
  box-shadow: inset 0 0 0 0.5px var(--dsh-glass-border), inset 0 1px 0 var(--dsh-glass-highlight) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="button"] [class$="_newSession"] {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.55)) !important;
  border-color: var(--dsh-glass-border) !important;
  border-radius: calc(var(--dsh-glass-radius, 16px) * 0.75) !important;
  box-shadow: 0 8px 24px var(--dsh-glass-shadow), inset 0 1px 0 var(--dsh-glass-highlight) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"][data-dsh-cbg-glass-surfaces~="button"] [class$="_newSession"]:hover {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.78)) !important;
}
.dsh-cbg-layer {
  display: none;
}
body[data-dsh-cbg-image="on"] .dsh-cbg-layer {
  display: block;
}
#dsh-cbg-image {
  position: fixed;
  inset: 0;
  z-index: -2;
  pointer-events: none;
  background-image: var(--dsh-bg-image, none);
  background-repeat: no-repeat;
  background-size: var(--dsh-bg-size, cover);
  background-position: var(--dsh-bg-pos, 50% 50%);
}
#dsh-cbg-veil {
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: rgba(0, 0, 0, var(--dsh-bg-dim, 0.35));
  -webkit-backdrop-filter: blur(var(--dsh-bg-blur, 0px));
  backdrop-filter: blur(var(--dsh-bg-blur, 0px));
}
body:not([data-ds-dark-theme]) #dsh-cbg-veil {
  background: rgba(255, 255, 255, var(--dsh-bg-dim, 0.35));
}
.dsh-cbg-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-width: 760px;
  color: var(--dsw-alias-label-primary);
}
.dsh-cbg-heading {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  line-height: 26px;
}
.dsh-cbg-intro {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 13px;
  line-height: 20px;
}
.dsh-cbg-card {
  display: flex;
  gap: 16px;
  padding: 16px;
  align-items: stretch;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-3);
}
.dsh-cbg-preview {
  position: relative;
  display: flex;
  flex: 0 0 280px;
  width: 280px;
  height: 170px;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md);
  background-color: var(--dsw-alias-bg-layer-4);
  background-repeat: no-repeat;
  background-position: center;
  background-size: cover;
}
.dsh-cbg-preview[data-drag="on"] {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.dsh-cbg-placeholder {
  padding: 0 20px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
  text-align: center;
}
.dsh-cbg-previewVeil {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-color: rgba(0, 0, 0, var(--dsh-bg-dim, 0.35));
  -webkit-backdrop-filter: blur(var(--dsh-bg-blur, 0px));
  backdrop-filter: blur(var(--dsh-bg-blur, 0px));
}
body:not([data-ds-dark-theme]) .dsh-cbg-previewVeil {
  background-color: rgba(255, 255, 255, var(--dsh-bg-dim, 0.35));
}
.dsh-cbg-actions {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
}
.dsh-cbg-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 20px;
  cursor: pointer;
  user-select: none;
}
.dsh-cbg-toggle input {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--dsw-alias-state-business-primary);
}
.dsh-cbg-meta {
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-cbg-actionRow {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.dsh-cbg-button {
  box-sizing: border-box;
  height: 32px;
  padding: 0 12px;
  appearance: none;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-4);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  cursor: pointer;
}
.dsh-cbg-button:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
}
.dsh-cbg-button:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.dsh-cbg-button:disabled {
  opacity: 0.5;
  cursor: default;
}
.dsh-cbg-buttonPrimary {
  border-color: transparent;
  background: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-label-primary-foreground);
}
.dsh-cbg-buttonPrimary:hover:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover);
  opacity: 1;
}
.dsh-cbg-styleOptions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.dsh-cbg-styleButton {
  box-sizing: border-box;
  flex: 1 1 64px;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  appearance: none;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-4);
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12.5px;
  line-height: 18px;
  white-space: nowrap;
  cursor: pointer;
}
.dsh-cbg-styleButton:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.dsh-cbg-styleButton:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.dsh-cbg-styleButton.is-selected {
  border-color: transparent !important;
  background: var(--dsw-alias-button-primary-fill) !important;
  color: var(--dsw-alias-label-primary-foreground) !important;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12) !important;
}
.dsh-cbg-rowDisabled {
  opacity: 0.55;
}
.dsh-cbg-rowDisabled .dsh-cbg-range {
  cursor: not-allowed;
}
.dsh-cbg-error {
  color: var(--dsw-alias-label-error, var(--dsw-alias-state-error-primary, #d14343));
  font-size: 12px;
  line-height: 18px;
}
.dsh-cbg-controls {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-3);
}
.dsh-cbg-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) 54px;
  gap: 12px;
  align-items: center;
  font-size: 13px;
  line-height: 20px;
}
.dsh-cbg-rowLabel {
  color: var(--dsw-alias-label-secondary);
}
.dsh-cbg-rowValue {
  color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.dsh-cbg-range {
  width: 100%;
  margin: 0;
  accent-color: var(--dsw-alias-state-business-primary);
}
.dsh-cbg-select {
  box-sizing: border-box;
  width: 100%;
  height: 32px;
  padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-4);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
}
.dsh-cbg-select:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.dsh-cbg-hint {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-cbg-surfaces {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--dsw-alias-border-l2);
}
.dsh-cbg-surfacesTitle,
.dsh-cbg-cardTitle {
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 20px;
}
.dsh-cbg-surfaceGroup {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dsh-cbg-surfaceGroupLabel {
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-cbg-surfaceOptions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
}
.dsh-cbg-surfaceOption {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
  user-select: none;
}
.dsh-cbg-surfaceOption input {
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--dsw-alias-state-business-primary);
}
.dsh-cbg-rowDisabled .dsh-cbg-surfaceOption {
  cursor: default;
}
.dsh-cbg-surfaces .dsh-cbg-hint {
  margin: 0;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] .dsh-cbg-card,
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] .dsh-cbg-controls {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.5)) !important;
  border-color: var(--dsh-glass-border) !important;
  border-radius: var(--dsh-glass-radius, 16px) !important;
  box-shadow: inset 0 1px 0 var(--dsh-glass-highlight);
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] .dsh-cbg-button:not(.dsh-cbg-buttonPrimary) {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.55)) !important;
  border-color: var(--dsh-glass-border) !important;
  box-shadow: inset 0 1px 0 var(--dsh-glass-highlight) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] .dsh-cbg-button:not(.dsh-cbg-buttonPrimary):hover:not(:disabled) {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.72)) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] .dsh-cbg-buttonPrimary {
  box-shadow: 0 6px 20px var(--dsh-glass-shadow), inset 0 1px 0 rgba(255, 255, 255, 0.22) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] .dsh-cbg-select {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.55)) !important;
  border-color: var(--dsh-glass-border) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] .dsh-cbg-styleButton {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.55)) !important;
  border-color: var(--dsh-glass-border) !important;
  color: var(--dsw-alias-label-secondary) !important;
  box-shadow: inset 0 1px 0 var(--dsh-glass-highlight) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] .dsh-cbg-styleButton:hover:not(:disabled):not(.is-selected) {
  background: rgba(var(--dsh-glass-rgb), calc(var(--dsh-glass-alpha) * 0.78)) !important;
  color: var(--dsw-alias-label-primary) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-glass="on"] .dsh-cbg-styleButton.is-selected {
  background: var(--dsw-alias-button-primary-fill) !important;
  border-color: transparent !important;
  color: var(--dsw-alias-label-primary-foreground) !important;
  box-shadow: 0 4px 12px var(--dsh-glass-shadow) !important;
}
/* 右侧栏整块统一跟随按背景选出的字色；里面的卡片/标签底板反向变成
   深/浅玻璃，避免白字落在白底上。左侧栏仍跟随主题。 */
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [class$="_rightbarCol"] {
  --dsw-alias-label-primary: var(--dsh-auto-label-primary) !important;
  --dsw-alias-label-primary-inverted: var(--dsh-auto-label-inverted) !important;
  --dsw-alias-label-secondary: color-mix(in srgb, var(--dsh-auto-label-primary) 86%, transparent) !important;
  --dsw-alias-label-tertiary: color-mix(in srgb, var(--dsh-auto-label-primary) 72%, transparent) !important;
  --dsw-alias-label-caption: color-mix(in srgb, var(--dsh-auto-label-primary) 58%, transparent) !important;
  --dsh-outline-rgb: var(--dsh-auto-outline-rgb);
  -webkit-text-stroke-color: rgba(var(--dsh-auto-outline-rgb), var(--dsh-text-outline-alpha, 0.5));
  --dsh-glass-rgb: var(--dsh-tone-surface-rgb);
  --dsh-glass-border: var(--dsh-tone-surface-border);
  --dsh-glass-highlight: var(--dsh-tone-surface-highlight);
  --dsh-glass-shadow: var(--dsh-tone-surface-shadow);
  color: var(--dsh-auto-label-primary) !important;
}
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [class$="_rightbarCol"] * {
  --dsw-alias-label-primary: var(--dsh-auto-label-primary) !important;
  --dsw-alias-label-primary-inverted: var(--dsh-auto-label-inverted) !important;
  --dsw-alias-label-secondary: color-mix(in srgb, var(--dsh-auto-label-primary) 86%, transparent) !important;
  --dsw-alias-label-tertiary: color-mix(in srgb, var(--dsh-auto-label-primary) 72%, transparent) !important;
  --dsw-alias-label-caption: color-mix(in srgb, var(--dsh-auto-label-primary) 58%, transparent) !important;
  --dsh-outline-rgb: var(--dsh-auto-outline-rgb);
  -webkit-text-stroke-color: rgba(var(--dsh-auto-outline-rgb), var(--dsh-text-outline-alpha, 0.5));
}
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [class$="_rightbarCol"] button[class*="_button_"] {
  --dsw-alias-label-primary: var(--dsh-auto-label-primary) !important;
  --dsw-alias-label-secondary: color-mix(in srgb, var(--dsh-auto-label-primary) 86%, transparent) !important;
  --dsw-alias-label-tertiary: color-mix(in srgb, var(--dsh-auto-label-primary) 72%, transparent) !important;
  --dsw-alias-label-caption: color-mix(in srgb, var(--dsh-auto-label-primary) 58%, transparent) !important;
  --dsh-outline-rgb: var(--dsh-auto-outline-rgb);
  -webkit-text-stroke-color: rgba(var(--dsh-auto-outline-rgb), var(--dsh-text-outline-alpha, 0.5));
}
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [class$="_rightbarCol"] [data-dsh-cbg-tone-surface] {
  color: var(--dsh-auto-label-primary) !important;
  background-color: rgba(var(--dsh-tone-surface-rgb), var(--dsh-tone-surface-alpha)) !important;
  border-color: var(--dsh-tone-surface-border) !important;
  box-shadow: inset 0 1px 0 var(--dsh-tone-surface-highlight), 0 8px 28px var(--dsh-tone-surface-shadow) !important;
}
/* The sidebar lists use a decorative fade strip; keep it invisible instead of
   turning it into an opaque horizontal bar. */
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [class$="_rightbarCol"] [class$="_fade"] {
  background: transparent !important;
  box-shadow: none !important;
  border-color: transparent !important;
}
/* Every rightbar text node uses the selected tone, including syntax-highlighted
   code that normally uses its own colors. */
body[data-dsh-bg="on"][data-dsh-cbg-image="on"][data-dsh-cbg-text-tone] [class$="_rightbarCol"] * {
  color: var(--dsh-auto-label-primary) !important;
}
`;

    function installStyles() {
      if (typeof document === "undefined") return null;
      const tag = document.createElement("style");
      tag.dataset.plugin = PLUGIN_ID;
      tag.dataset.pluginCss = `${PLUGIN_ID}/style.css`;
      tag.textContent = CSS;
      document.head.appendChild(tag);
      return tag;
    }

    // ---------- Store ----------

    function createStore(themePreference = "system") {
      let snapshot = {
        ...loadSettings(),
        themePreference: typeof themePreference === "string" ? themePreference : "system",
        ready: false,
        busy: false,
        error: null,
        imageUrl: null,
        imageName: "",
        imageSize: 0,
        imageWidth: 0,
        imageHeight: 0,
        imageTone: null
      };

      const listeners = new Set();
      let disposed = false;
      let imageLayer = null;
      let veilLayer = null;
      let toneSurfaceObserver = null;
      let toneSurfaceTimer = 0;

      function emit() {
        for (const listener of Array.from(listeners)) {
          try {
            listener();
          } catch {
            // A broken consumer must not stop the rest.
          }
        }
      }

      function toneSurfaceTrackingActive() {
        if (disposed || typeof document === "undefined") return false;
        const body = document.body;
        return (
          !!body &&
          body.getAttribute("data-dsh-cbg-image") === "on" &&
          Boolean(body.getAttribute("data-dsh-cbg-text-tone"))
        );
      }

      function scheduleToneSurfaceSync(delay = 180) {
        if (disposed || typeof window === "undefined" || !toneSurfaceTrackingActive()) return;
        if (toneSurfaceTimer) window.clearTimeout(toneSurfaceTimer);
        toneSurfaceTimer = window.setTimeout(() => {
          toneSurfaceTimer = 0;
          if (disposed || !toneSurfaceTrackingActive()) return;
          syncToneSurfaceMarks();
        }, delay);
      }

      function syncToneSurfaceTracking() {
        const active = toneSurfaceTrackingActive();
        if (active) {
          if (
            toneSurfaceObserver === null &&
            typeof MutationObserver === "function" &&
            typeof document !== "undefined" &&
            document.body
          ) {
            toneSurfaceObserver = new MutationObserver(() => scheduleToneSurfaceSync());
            // Messages, rightbar tabs and cards appear/become selected without
            // necessarily replacing their children, so watch classes too.
            toneSurfaceObserver.observe(document.body, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: ["class"]
            });
          }
          scheduleToneSurfaceSync(60);
        } else {
          if (toneSurfaceObserver !== null) {
            toneSurfaceObserver.disconnect();
            toneSurfaceObserver = null;
          }
          if (toneSurfaceTimer) {
            window.clearTimeout(toneSurfaceTimer);
            toneSurfaceTimer = 0;
          }
          if (typeof document !== "undefined") syncToneSurfaceMarks();
        }
      }

      function stopToneSurfaceTracking() {
        if (toneSurfaceObserver !== null) {
          toneSurfaceObserver.disconnect();
          toneSurfaceObserver = null;
        }
        if (toneSurfaceTimer && typeof window !== "undefined") {
          window.clearTimeout(toneSurfaceTimer);
          toneSurfaceTimer = 0;
        }
        if (typeof document !== "undefined") {
          for (const el of document.querySelectorAll(`[${TONE_SURFACE_MARK}]`)) {
            el.removeAttribute(TONE_SURFACE_MARK);
          }
        }
      }

      function applyVisuals() {
        if (typeof document === "undefined") return;
        const root = document.documentElement;
        if (root) {
          root.style.setProperty("--dsh-bg-dim", String(snapshot.dim / 100));
          root.style.setProperty("--dsh-bg-blur", `${snapshot.blur}px`);
          root.style.setProperty("--dsh-bg-pos", `${snapshot.posX}% ${snapshot.posY}%`);
          root.style.setProperty("--dsh-bg-size", snapshot.fit === "contain" ? "contain" : "cover");
          root.style.setProperty("--dsh-glass-blur", `${snapshot.glassBlur}px`);
          root.style.setProperty("--dsh-glass-alpha", String(snapshot.glassOpacity / 100));
          root.style.setProperty(
            "--dsh-glass-alpha-strong",
            String(Math.min(0.92, snapshot.glassOpacity / 100 + 0.12))
          );
          root.style.setProperty("--dsh-glass-radius", `${snapshot.glassRadius}px`);
          root.style.setProperty(
            "--dsh-glass-inset",
            `${Math.min(10, snapshot.glassRadius / 2)}px`
          );
          root.style.setProperty("--dsh-text-outline-alpha", String(snapshot.textOutline / 100));
          if (snapshot.imageUrl) {
            root.style.setProperty("--dsh-bg-image", `url("${snapshot.imageUrl}")`);
          } else {
            root.style.removeProperty("--dsh-bg-image");
          }
        }
        const body = document.body;
        if (!body) return;
        // data-dsh-bg 表示“有背景表面需要透出”（背景图或玻璃任意一个开启），
        // data-dsh-cbg-image 只控制图片/遮罩两层，data-dsh-cbg-glass 控制玻璃。
        // 这样关闭背景图后仍然可以单独使用毛玻璃，反过来也一样。
        const imageActive = !disposed && snapshot.enabled && Boolean(snapshot.imageUrl);
        const glassActive = !disposed && snapshot.glass;
        const surfaceActive = imageActive || glassActive;

        if (surfaceActive) {
          body.setAttribute("data-dsh-bg", "on");
        } else {
          body.removeAttribute("data-dsh-bg");
        }
        if (glassActive) {
          const enabledSurfaces = Object.keys(GLASS_SURFACE_DEFAULTS).filter(
            (key) => snapshot.glassSurfaces && snapshot.glassSurfaces[key] !== false
          );
          body.setAttribute("data-dsh-cbg-glass", "on");
          if (enabledSurfaces.length > 0) {
            body.setAttribute("data-dsh-cbg-glass-surfaces", enabledSurfaces.join(" "));
          } else {
            body.removeAttribute("data-dsh-cbg-glass-surfaces");
          }
        } else {
          body.removeAttribute("data-dsh-cbg-glass");
          body.removeAttribute("data-dsh-cbg-glass-surfaces");
        }
        if (imageActive) {
          body.setAttribute("data-dsh-cbg-image", "on");
        } else {
          body.removeAttribute("data-dsh-cbg-image");
        }
        const toneMode = normalizeTextTone(snapshot.textTone);
        let resolvedTextTone = null;
        if (imageActive) {
          if (toneMode === "light" || toneMode === "dark") {
            resolvedTextTone = toneMode;
          } else if (
            toneMode === "auto" &&
            (snapshot.imageTone === "light" || snapshot.imageTone === "dark")
          ) {
            resolvedTextTone = snapshot.imageTone;
          }
        }
        if (resolvedTextTone) {
          body.setAttribute("data-dsh-cbg-text-tone", resolvedTextTone);
        } else {
          body.removeAttribute("data-dsh-cbg-text-tone");
        }
        syncToneSurfaceTracking();
      }

      function ensureLayers() {
        if (typeof document === "undefined") return;
        const body = document.body;
        if (!body) return;
        if (imageLayer === null || !imageLayer.isConnected) {
          imageLayer = document.createElement("div");
          imageLayer.id = "dsh-cbg-image";
          imageLayer.className = "dsh-cbg-layer";
          imageLayer.setAttribute("aria-hidden", "true");
          body.insertBefore(imageLayer, body.firstChild);
        }
        if (veilLayer === null || !veilLayer.isConnected) {
          veilLayer = document.createElement("div");
          veilLayer.id = "dsh-cbg-veil";
          veilLayer.className = "dsh-cbg-layer";
          veilLayer.setAttribute("aria-hidden", "true");
          body.insertBefore(veilLayer, imageLayer.nextSibling);
        }
      }

      function update(patch, persist = false) {
        snapshot = { ...snapshot, ...patch };
        if (persist) saveSettings(snapshot);
        applyVisuals();
        emit();
      }

      function setOption(key, value) {
        const next = normalizeSettings({ ...snapshot, [key]: value });
        snapshot = { ...snapshot, ...next };
        saveSettings(snapshot);
        applyVisuals();
        emit();
      }

      function setGlassSurface(key, enabled) {
        if (disposed || !(key in GLASS_SURFACE_DEFAULTS)) return;
        const next = normalizeSettings({
          ...snapshot,
          glassSurfaces: {
            ...normalizeGlassSurfaces(snapshot.glassSurfaces),
            [key]: enabled === true
          }
        });
        snapshot = { ...snapshot, ...next };
        saveSettings(snapshot);
        applyVisuals();
        emit();
      }

      async function loadStoredImage() {
        try {
          const record = await getImageRecord();
          if (disposed) return;
          if (record && record.blob instanceof Blob) {
            let imageTone =
              record.tone === "light" || record.tone === "dark" ? record.tone : null;
            if (imageTone === null) {
              try {
                const info = await readImageInfo(record.blob);
                if (disposed) return;
                imageTone = info.imageTone;
              } catch {
                // 图片能显示但读不出像素时退回跟随主题。
                imageTone = null;
              }
            }
            const url = URL.createObjectURL(record.blob);
            if (disposed) {
              URL.revokeObjectURL(url);
              return;
            }
            update({
              imageUrl: url,
              imageName: typeof record.name === "string" ? record.name : "背景图片",
              imageSize: typeof record.size === "number" ? record.size : record.blob.size,
              imageWidth: typeof record.width === "number" ? record.width : 0,
              imageHeight: typeof record.height === "number" ? record.height : 0,
              imageTone,
              ready: true,
              error: null
            });
          } else {
            update({ ready: true });
          }
        } catch (error) {
          if (disposed) return;
          update({ ready: true, error: `读取已保存的背景图失败：${messageOf(error)}` });
        }
      }

      async function setImage(file) {
        if (disposed || snapshot.busy || !file) return;
        update({ busy: true, error: null });
        try {
          if (file.size === 0) throw new Error("这个文件是空的。");
          if (file.size > MAX_FILE_BYTES) throw new Error("图片太大了（超过 64 MB）。");
          const size = await readImageInfo(file);
          if (disposed) return;
          await putImageRecord({
            id: IMAGE_KEY,
            name: file.name || "background",
            type: file.type || "",
            size: file.size,
            width: size.width,
            height: size.height,
            tone: size.imageTone,
            addedAt: Date.now(),
            blob: file
          });
          if (disposed) return;
          const nextUrl = URL.createObjectURL(file);
          const oldUrl = snapshot.imageUrl;
          update(
            {
              imageUrl: nextUrl,
              imageName: file.name || "背景图片",
              imageSize: file.size,
              imageWidth: size.width,
              imageHeight: size.height,
              imageTone: size.imageTone,
              enabled: true,
              busy: false,
              error: null
            },
            true
          );
          if (oldUrl) URL.revokeObjectURL(oldUrl);
        } catch (error) {
          if (disposed) return;
          update({ busy: false, error: messageOf(error) });
        }
      }

      async function removeImage() {
        if (disposed || snapshot.busy) return;
        update({ busy: true, error: null });
        try {
          await deleteImageRecord();
          if (disposed) return;
          const oldUrl = snapshot.imageUrl;
          update(
            {
              imageUrl: null,
              imageName: "",
              imageSize: 0,
              imageWidth: 0,
              imageHeight: 0,
              imageTone: null,
              enabled: false,
              busy: false,
              error: null
            },
            true
          );
          if (oldUrl) URL.revokeObjectURL(oldUrl);
        } catch (error) {
          if (disposed) return;
          update({ busy: false, error: messageOf(error) });
        }
      }

      function resetAppearance() {
        const next = normalizeSettings({
          ...snapshot,
          dim: DEFAULT_SETTINGS.dim,
          blur: DEFAULT_SETTINGS.blur,
          fit: DEFAULT_SETTINGS.fit,
          posX: DEFAULT_SETTINGS.posX,
          posY: DEFAULT_SETTINGS.posY,
          glass: DEFAULT_SETTINGS.glass,
          glassBlur: DEFAULT_SETTINGS.glassBlur,
          glassOpacity: DEFAULT_SETTINGS.glassOpacity,
          glassRadius: DEFAULT_SETTINGS.glassRadius,
          glassSurfaces: { ...GLASS_SURFACE_DEFAULTS },
          textTone: DEFAULT_SETTINGS.textTone,
          textOutline: DEFAULT_SETTINGS.textOutline
        });
        snapshot = { ...snapshot, ...next };
        saveSettings(snapshot);
        applyVisuals();
        emit();
      }

      /** 只同步 DSH 的主题偏好（由 theme 服务持久化，不写入插件自己的 localStorage）。 */
      function setThemePreference(preference) {
        if (disposed || typeof preference !== "string" || preference.length === 0) return;
        if (snapshot.themePreference === preference) return;
        snapshot = { ...snapshot, themePreference: preference };
        scheduleToneSurfaceSync(240);
        emit();
      }

      /** 把主题切换失败之类的局部错误显示到设置面板。 */
      function setError(message) {
        if (disposed) return;
        update({ error: message || null });
      }

      function start() {
        ensureLayers();
        applyVisuals();
        if (imageLayer === null) {
          window.setTimeout(() => {
            if (disposed) return;
            ensureLayers();
            applyVisuals();
          }, 100);
        }
        void loadStoredImage();
      }

      function dispose() {
        if (disposed) return;
        disposed = true;
        listeners.clear();
        stopToneSurfaceTracking();
        if (typeof document !== "undefined") {
          const body = document.body;
          if (body) {
            body.removeAttribute("data-dsh-bg");
            body.removeAttribute("data-dsh-cbg-glass");
            body.removeAttribute("data-dsh-cbg-glass-surfaces");
            body.removeAttribute("data-dsh-cbg-image");
            body.removeAttribute("data-dsh-cbg-text-tone");
          }
          const root = document.documentElement;
          if (root) {
            for (const name of [
              "--dsh-bg-image",
              "--dsh-bg-dim",
              "--dsh-bg-blur",
              "--dsh-bg-pos",
              "--dsh-bg-size",
              "--dsh-glass-blur",
              "--dsh-glass-alpha",
              "--dsh-glass-alpha-strong",
              "--dsh-glass-radius",
              "--dsh-glass-inset",
              "--dsh-text-outline-alpha"
            ]) {
              root.style.removeProperty(name);
            }
          }
          if (imageLayer) {
            imageLayer.remove();
            imageLayer = null;
          }
          if (veilLayer) {
            veilLayer.remove();
            veilLayer = null;
          }
        }
        if (snapshot.imageUrl) {
          URL.revokeObjectURL(snapshot.imageUrl);
          snapshot = { ...snapshot, imageUrl: null };
        }
      }

      function subscribe(listener) {
        if (typeof listener !== "function") return () => {};
        listeners.add(listener);
        return () => listeners.delete(listener);
      }

      function getSnapshot() {
        return snapshot;
      }

      return {
        getSnapshot,
        subscribe,
        start,
        dispose,
        setImage,
        removeImage,
        setOption,
        setGlassSurface,
        resetAppearance,
        setThemePreference,
        setError
      };
    }

    // ---------- Settings section ----------

    function BackgroundSection({ backgroundStore, setThemePreference }) {
      const store = backgroundStore;
      const [snap, setSnap] = useState(() => (store ? store.getSnapshot() : null));
      const [dragging, setDragging] = useState(false);
      const fileRef = useRef(null);

      useEffect(() => {
        if (!store) return undefined;
        const sync = () => setSnap(store.getSnapshot());
        sync();
        return store.subscribe(sync);
      }, [store]);

      if (!store || !snap) return null;

      // 当前生效的风格：关闭玻璃时显示「关闭」，否则按 DSH 的主题偏好显示
      //「自动 / 明亮玻璃 / 深色玻璃」。主题偏好由 theme 服务持久化，所以刷新后仍保留。
      const selectedGlassStyle = !snap.glass
        ? "off"
        : snap.themePreference === "light" || snap.themePreference === "dark"
          ? snap.themePreference
          : "system";

      const selectGlassStyle = (styleId) => {
        if (styleId === "off") {
          store.setOption("glass", false);
          return;
        }
        store.setOption("glass", true);
        if (
          (styleId === "system" || styleId === "light" || styleId === "dark") &&
          typeof setThemePreference === "function"
        ) {
          const error = setThemePreference(styleId);
          if (error) store.setError(error);
        }
      };

      const glassRowClass = (base) =>
        `${base}${snap.glass ? "" : " dsh-cbg-rowDisabled"}`;

      const resolvedTextTone =
        snap.textTone === "light" || snap.textTone === "dark"
          ? snap.textTone
          : snap.textTone === "auto" && (snap.imageTone === "light" || snap.imageTone === "dark")
            ? snap.imageTone
            : null;

      const openPicker = () => {
        if (fileRef.current) fileRef.current.click();
      };

      const acceptFile = (file) => {
        if (file) void store.setImage(file);
      };

      const onFileChange = (event) => {
        const file = event.target.files && event.target.files[0];
        acceptFile(file);
        event.target.value = "";
      };

      const onDragOver = (event) => {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        if (!dragging) setDragging(true);
      };

      const onDragLeave = () => setDragging(false);

      const onDrop = (event) => {
        event.preventDefault();
        setDragging(false);
        const file =
          event.dataTransfer && event.dataTransfer.files
            ? event.dataTransfer.files[0]
            : null;
        acceptFile(file);
      };

      const metaParts = [];
      if (snap.imageName) metaParts.push(snap.imageName);
      if (snap.imageWidth > 0 && snap.imageHeight > 0) {
        metaParts.push(`${snap.imageWidth}×${snap.imageHeight}`);
      }
      if (snap.imageSize > 0) metaParts.push(formatBytes(snap.imageSize));

      const previewStyle = snap.imageUrl
        ? {
            backgroundImage: `url("${snap.imageUrl}")`,
            backgroundSize: snap.fit === "contain" ? "contain" : "cover",
            backgroundPosition: `${snap.posX}% ${snap.posY}%`
          }
        : undefined;

      return h(
        "div",
        { className: "dsh-cbg-section" },
        h("h2", { className: "dsh-cbg-heading" }, "背景与界面玻璃"),
        h(
          "p",
          { className: "dsh-cbg-intro" },
          "选一张本地图片铺在界面后面，图片只保存在这台电脑的浏览器里，不会上传。默认不遮罩、不做整体模糊，背景保持清晰；需要时再调下面的遮罩和背景图模糊。"
        ),
        h(
          "div",
          { className: "dsh-cbg-card" },
          h(
            "div",
            {
              className: "dsh-cbg-preview",
              "data-drag": dragging ? "on" : undefined,
              style: previewStyle,
              onDragOver,
              onDragLeave,
              onDrop
            },
            snap.imageUrl
              ? h("div", { className: "dsh-cbg-previewVeil" })
              : h(
                  "div",
                  { className: "dsh-cbg-placeholder" },
                  snap.ready
                    ? "把图片拖到这里，或者点下面的按钮选一张"
                    : "正在读取已保存的背景图…"
                )
          ),
          h(
            "div",
            { className: "dsh-cbg-actions" },
            h(
              "label",
              { className: "dsh-cbg-toggle" },
              h("input", {
                type: "checkbox",
                checked: snap.enabled,
                disabled: !snap.imageUrl || snap.busy,
                onChange: (event) => store.setOption("enabled", event.target.checked)
              }),
              h("span", null, "启用背景")
            ),
            metaParts.length > 0
              ? h(
                  "div",
                  { className: "dsh-cbg-meta", title: snap.imageName },
                  metaParts.join(" · ")
                )
              : null,
            h(
              "div",
              { className: "dsh-cbg-actionRow" },
              h(
                "button",
                {
                  type: "button",
                  className: "dsh-cbg-button dsh-cbg-buttonPrimary",
                  onClick: openPicker,
                  disabled: snap.busy
                },
                snap.busy ? "正在读取…" : snap.imageUrl ? "换一张图片" : "选择图片"
              ),
              snap.imageUrl
                ? h(
                    "button",
                    {
                      type: "button",
                      className: "dsh-cbg-button",
                      onClick: () => void store.removeImage(),
                      disabled: snap.busy
                    },
                    "移除图片"
                  )
                : null
            ),
            snap.error
              ? h("div", { className: "dsh-cbg-error", role: "alert" }, snap.error)
              : null
          )
        ),
        h("input", {
          ref: fileRef,
          type: "file",
          accept: "image/*",
          style: { display: "none" },
          onChange: onFileChange
        }),
        h(
          "div",
          { className: "dsh-cbg-controls" },
          h(
            "div",
            { className: "dsh-cbg-row" },
            h("span", { className: "dsh-cbg-rowLabel" }, "遮罩"),
            h("input", {
              className: "dsh-cbg-range",
              type: "range",
              min: 0,
              max: 85,
              step: 1,
              value: snap.dim,
              "aria-label": "遮罩",
              onChange: (event) => store.setOption("dim", Number(event.target.value))
            }),
            h("span", { className: "dsh-cbg-rowValue" }, `${snap.dim}%`)
          ),
          h(
            "div",
            { className: "dsh-cbg-row" },
            h("span", { className: "dsh-cbg-rowLabel" }, "背景图模糊"),
            h("input", {
              className: "dsh-cbg-range",
              type: "range",
              min: 0,
              max: 24,
              step: 1,
              value: snap.blur,
              "aria-label": "背景图模糊",
              onChange: (event) => store.setOption("blur", Number(event.target.value))
            }),
            h("span", { className: "dsh-cbg-rowValue" }, `${snap.blur}px`)
          ),
          h(
            "div",
            { className: "dsh-cbg-row" },
            h("span", { className: "dsh-cbg-rowLabel" }, "显示方式"),
            h(
              "select",
              {
                className: "dsh-cbg-select",
                value: snap.fit,
                "aria-label": "显示方式",
                onChange: (event) => store.setOption("fit", event.target.value)
              },
              h("option", { value: "cover" }, "铺满（裁切）"),
              h("option", { value: "contain" }, "完整显示")
            ),
            h("span", { className: "dsh-cbg-rowValue" }, "")
          ),
          h(
            "div",
            { className: "dsh-cbg-row" },
            h("span", { className: "dsh-cbg-rowLabel" }, "水平位置"),
            h("input", {
              className: "dsh-cbg-range",
              type: "range",
              min: 0,
              max: 100,
              step: 1,
              value: snap.posX,
              "aria-label": "水平位置",
              onChange: (event) => store.setOption("posX", Number(event.target.value))
            }),
            h("span", { className: "dsh-cbg-rowValue" }, `${snap.posX}%`)
          ),
          h(
            "div",
            { className: "dsh-cbg-row" },
            h("span", { className: "dsh-cbg-rowLabel" }, "垂直位置"),
            h("input", {
              className: "dsh-cbg-range",
              type: "range",
              min: 0,
              max: 100,
              step: 1,
              value: snap.posY,
              "aria-label": "垂直位置",
              onChange: (event) => store.setOption("posY", Number(event.target.value))
            }),
            h("span", { className: "dsh-cbg-rowValue" }, `${snap.posY}%`)
          )
        ),
        h(
          "div",
          { className: "dsh-cbg-controls" },
          h("div", { className: "dsh-cbg-cardTitle" }, "文字颜色"),
          h(
            "div",
            { className: "dsh-cbg-row" },
            h("span", { className: "dsh-cbg-rowLabel" }, "背景上文字"),
            h(
              "select",
              {
                className: "dsh-cbg-select",
                value: snap.textTone,
                "aria-label": "背景上文字颜色",
                onChange: (event) => store.setOption("textTone", event.target.value)
              },
              TEXT_TONE_OPTIONS.map((option) =>
                h("option", { key: option.id, value: option.id }, option.label)
              )
            ),
            h(
              "span",
              { className: "dsh-cbg-rowValue" },
              snap.textTone === "auto"
                ? resolvedTextTone === "light"
                  ? "浅色字"
                  : resolvedTextTone === "dark"
                    ? "深色字"
                    : ""
                : ""
            )
          ),
          h(
            "div",
            { className: "dsh-cbg-row" },
            h("span", { className: "dsh-cbg-rowLabel" }, "文字描边"),
            h("input", {
              className: "dsh-cbg-range",
              type: "range",
              min: 0,
              max: 100,
              step: 1,
              value: snap.textOutline,
              "aria-label": "文字描边",
              onChange: (event) => store.setOption("textOutline", Number(event.target.value))
            }),
            h("span", { className: "dsh-cbg-rowValue" }, `${snap.textOutline}%`)
          ),
          h(
            "p",
            { className: "dsh-cbg-hint" },
            "自动只按背景图中间区域的明暗选浅色字或深色字，不看当前是明亮还是深色玻璃；作用于没有毛玻璃的对话区和左下角账号。右侧栏整块文字（包括代码高亮和嵌套卡片里的字）会统一跟随这个字色，里面的卡片/标签底板会自动换成反向的深/浅玻璃；对话区里自带底色的代码块、按钮、卡片、输入框保持主题色；左侧栏、菜单和弹窗仍跟随主题。"
          ),
          h(
            "p",
            { className: "dsh-cbg-hint" },
            "「文字描边」只给对话区里助手的回复文字、左侧栏文字和右侧栏文字加一圈半透明黑/白描边（自动取和字色相反的颜色），背景图开启时生效；描边越强越清楚，0% 关闭。"
          )
        ),
        h(
          "div",
          { className: "dsh-cbg-controls" },
          h(
            "div",
            { className: "dsh-cbg-row" },
            h("span", { className: "dsh-cbg-rowLabel" }, "界面玻璃"),
            h(
              "label",
              { className: "dsh-cbg-toggle" },
              h("input", {
                type: "checkbox",
                checked: snap.glass,
                onChange: (event) => store.setOption("glass", event.target.checked)
              }),
              h("span", null, "启用")
            ),
            h("span", { className: "dsh-cbg-rowValue" }, "")
          ),
          h(
            "div",
            { className: "dsh-cbg-row" },
            h("span", { className: "dsh-cbg-rowLabel" }, "玻璃风格"),
            h(
              "div",
              {
                className: "dsh-cbg-styleOptions",
                role: "group",
                "aria-label": "玻璃风格"
              },
              GLASS_STYLE_OPTIONS.map((option) =>
                h(
                  "button",
                  {
                    key: option.id,
                    type: "button",
                    className:
                      "dsh-cbg-styleButton" +
                      (option.id === selectedGlassStyle ? " is-selected" : ""),
                    "aria-pressed": option.id === selectedGlassStyle,
                    title: option.title,
                    onClick: () => selectGlassStyle(option.id)
                  },
                  option.label
                )
              )
            ),
            h("span", { className: "dsh-cbg-rowValue" }, "")
          ),
          h(
            "div",
            { className: glassRowClass("dsh-cbg-row") },
            h("span", { className: "dsh-cbg-rowLabel" }, "玻璃模糊"),
            h("input", {
              className: "dsh-cbg-range",
              type: "range",
              min: 0,
              max: 50,
              step: 1,
              value: snap.glassBlur,
              disabled: !snap.glass,
              "aria-label": "玻璃模糊",
              onChange: (event) => store.setOption("glassBlur", Number(event.target.value))
            }),
            h("span", { className: "dsh-cbg-rowValue" }, `${snap.glassBlur}px`)
          ),
          h(
            "div",
            { className: glassRowClass("dsh-cbg-row") },
            h("span", { className: "dsh-cbg-rowLabel" }, "玻璃浓度"),
            h("input", {
              className: "dsh-cbg-range",
              type: "range",
              min: 0,
              max: 85,
              step: 1,
              value: snap.glassOpacity,
              disabled: !snap.glass,
              "aria-label": "玻璃浓度",
              onChange: (event) => store.setOption("glassOpacity", Number(event.target.value))
            }),
            h("span", { className: "dsh-cbg-rowValue" }, `${snap.glassOpacity}%`)
          ),
          h(
            "div",
            { className: glassRowClass("dsh-cbg-row") },
            h("span", { className: "dsh-cbg-rowLabel" }, "玻璃圆角"),
            h("input", {
              className: "dsh-cbg-range",
              type: "range",
              min: 0,
              max: 32,
              step: 1,
              value: snap.glassRadius,
              disabled: !snap.glass,
              "aria-label": "玻璃圆角",
              onChange: (event) => store.setOption("glassRadius", Number(event.target.value))
            }),
            h("span", { className: "dsh-cbg-rowValue" }, `${snap.glassRadius}px`)
          ),
          h(
            "div",
            {
              className: "dsh-cbg-surfaces" + (snap.glass ? "" : " dsh-cbg-rowDisabled")
            },
            h("div", { className: "dsh-cbg-surfacesTitle" }, "毛玻璃范围"),
            GLASS_SURFACE_GROUPS.map((group) =>
              h(
                "div",
                { key: group.id, className: "dsh-cbg-surfaceGroup" },
                h("span", { className: "dsh-cbg-surfaceGroupLabel" }, group.title),
                h(
                  "div",
                  { className: "dsh-cbg-surfaceOptions" },
                  group.items.map((item) =>
                    h(
                      "label",
                      { key: item.id, className: "dsh-cbg-surfaceOption" },
                      h("input", {
                        type: "checkbox",
                        checked: snap.glassSurfaces[item.id] !== false,
                        disabled: !snap.glass,
                        onChange: (event) =>
                          store.setGlassSurface(item.id, event.target.checked)
                      }),
                      item.label
                    )
                  )
                )
              )
            ),
            h(
              "p",
              { className: "dsh-cbg-hint" },
              "取消勾选后，该区域不再套毛玻璃，也不做背景模糊；例如取消「对话区」后，壁纸在对话区保持清晰，输入框和弹窗仍可保留毛玻璃。"
            )
          )
        ),
        h(
          "p",
          { className: "dsh-cbg-hint" },
          "背景图默认清晰：遮罩 0、背景图模糊 0px。遮罩越高背景越暗，模糊越高整张图越柔和；位置只在大图被裁切时看得到。"
        ),
        h(
          "p",
          { className: "dsh-cbg-hint" },
          "界面玻璃是总开关；具体哪些区域套毛玻璃由下面的「毛玻璃范围」决定。浓度越高越不透明，文字也越清楚；想让背景图更清晰，可以调低玻璃浓度或玻璃模糊。"
        ),
        h(
          "p",
          { className: "dsh-cbg-hint" },
          "「自动」跟随系统外观；选择明亮 / 深色玻璃会同步切换界面主题；「关闭」只收起毛玻璃，背景图和其他参数都会保留。"
        ),
        h(
          "div",
          { className: "dsh-cbg-actionRow" },
          h(
            "button",
            {
              type: "button",
              className: "dsh-cbg-button",
              onClick: () => store.resetAppearance(),
              disabled: snap.busy
            },
            "重置外观"
          )
        )
      );
    }

    // ---------- Plugin entry ----------

    // 需要 theme 服务来读取 / 切换 DSH 的界面主题；风格按钮会复用这套主题。
    const inject = ["slots", "theme"];

    function apply(ctx) {
      const style = installStyles();
      const initialTheme = ctx.theme.getTheme();
      const store = createStore(initialTheme && initialTheme.preference);
      const setThemePreference = (preference) => {
        try {
          ctx.theme.setTheme(preference);
          return null;
        } catch (error) {
          return messageOf(error);
        }
      };

      // 跟随 DSH 主题的变化，让风格按钮、设置页与 system 偏好保持同步。
      const disposeThemeListener = ctx.on("theme/change", (snapshot) => {
        if (snapshot && typeof snapshot.preference === "string") {
          store.setThemePreference(snapshot.preference);
        }
      });
      if (typeof disposeThemeListener === "function") {
        ctx.effect(
          () => () => {
            disposeThemeListener();
          },
          "dsh-custom-background: theme listener"
        );
      }

      ctx.effect(
        () => {
          store.start();
          return () => {
            store.dispose();
            if (style) style.remove();
          };
        },
        "dsh-custom-background: wallpaper"
      );

      ctx.effect(
        () => {
          const disposeSection = ctx.slots.inject("settings.section", () =>
            ctx.slots.register(
              {
                name: "settings.section",
                id: "custom-background",
                order: 5,
                label: () => "背景",
                inject: () => ({
                  backgroundStore: store,
                  setThemePreference
                })
              },
              BackgroundSection
            )
          );
          return () => {
            if (typeof disposeSection === "function") disposeSection();
          };
        },
        "dsh-custom-background: settings section"
      );
    }

    exports.apply = apply;
    exports.inject = inject;

    return module.exports;
  }
});
