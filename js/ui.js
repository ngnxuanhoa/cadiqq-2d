/* CADIQQ - Giao diện: ribbon, bảng thuộc tính, layer, hộp thoại */
(function (CAD) {
  'use strict';
  const G = CAD.G, E = CAD.E;
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'style') el.style.cssText = v;
      else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null) el.append(c.nodeType ? c : document.createTextNode(c));
    return el;
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- Biểu tượng (SVG 24×24) ---------- */
  const IC = {
    LINE: '<path d="M4 20L20 4"/><rect x="2.5" y="18.5" width="3" height="3"/><rect x="18.5" y="2.5" width="3" height="3"/>',
    PLINE: '<path d="M3 19L8 8l6 6 3-8c2 0 4 2 4 4"/>',
    CIRCLE: '<circle cx="12" cy="12" r="8"/><path d="M12 12h8"/><circle cx="12" cy="12" r=".8"/>',
    ARC: '<path d="M4 18A10 10 0 0 1 20 18"/><circle cx="4" cy="18" r="1"/><circle cx="20" cy="18" r="1"/>',
    RECTANG: '<rect x="3" y="6" width="18" height="12"/>',
    POLYGON: '<path d="M12 3l8 6-3 10H7L4 9z"/>',
    ELLIPSE: '<ellipse cx="12" cy="12" rx="9" ry="5.5"/>',
    SPLINE: '<path d="M3 17c3-10 6-10 9-3s6 7 9-6"/><circle cx="3" cy="17" r="1.2"/><circle cx="12" cy="14" r="1.2"/><circle cx="21" cy="8" r="1.2"/>',
    TEXT: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    MLEADERALIGN: '<path d="M14 3v18" stroke-dasharray="2 2"/><path d="M3 9l5-4h4M3 15l5-3h4M3 21l5-2h4M16 5h5M16 12h5M16 19h5"/>', MLEADERCOLLECT: '<path d="M3 21l5-9h2"/><circle cx="12.5" cy="12" r="2.5"/><circle cx="17.5" cy="12" r="2.5"/><path d="M20 12h2"/><path d="M3 21l.8-4 2.4 1.4z" fill="currentColor"/>', DIMBREAK: '<path d="M3 20l5-5M12.5 10.5L17 6h4"/><path d="M6 7l9 11"/><path d="M3 20l1-4 3 3z" fill="currentColor"/>', MLEADEREDIT: '<path d="M4 19L12 8h4M4 10l8-2"/><path d="M18 14v7M14.5 17.5h7"/><path d="M4 19l1-4 2.6 2z" fill="currentColor"/>', MLEADERSTYLE: '<path d="M3 13L9 5h4M15 3v4M15 5h4"/><path d="M8 21c0-3 2-3 3-4l8-8 2 2-8 8c-1 1-2 2-5 2z"/>',
    MTEXT: '<path d="M4 6V4h9v2M8.5 4v9M6.5 13h4"/><path d="M15 6h6M15 10h6M4 17h17M4 21h12"/>', MLEADER: '<path d="M4 20L13 8h4"/><path d="M4 11L13 8"/><path d="M4 20l1-5 3 2.5z" fill="currentColor"/><path d="M4 11l4-3 1 3z" fill="currentColor"/><path d="M18 5v6M18 5h4M18 8h3M18 11h4"/>', LEADER: '<path d="M4 20L13 8h4"/><path d="M4 20l1-5 3 2.5z" fill="currentColor"/><path d="M18 5v6M18 5h3M18 8h2"/>',
    POINT: '<path d="M12 7v10M7 12h10"/><circle cx="12" cy="12" r="1.5"/>',
    OPTIONS: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4M5.3 5.3l2.8 2.8M15.9 15.9l2.8 2.8M18.7 5.3l-2.8 2.8M8.1 15.9l-2.8 2.8"/>', STYLESMANAGER: '<rect x="3" y="4" width="18" height="16"/><path d="M6 8h5M6 12h5M6 16h5"/><path d="M14 8h5" stroke-width="1"/><path d="M14 12h5" stroke-width="2.5"/><path d="M14 16h5" stroke-width="4"/>', PREVIEW: '<path d="M5 3h10l4 4v14H5z"/><circle cx="11" cy="12" r="3.5"/><path d="M13.7 14.7L17 18"/>',
    GCSMOOTH: '<path d="M3 20h6c6 0 5-15 12-15"/><circle cx="9" cy="20" r="1.8"/>', GCCOINCIDENT: '<path d="M4 4l7 7M20 4l-7 7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 15v6"/>', GCCOLLINEAR: '<path d="M3 21l7-7M14 10l7-7"/>', GCCONCENTRIC: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>', GCFIX: '<rect x="5" y="11" width="14" height="9"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', GCPARALLEL: '<path d="M5 20L13 4M11 20l8-16"/>', GCPERPENDICULAR: '<path d="M3 20h18M12 20V4"/>', GCHORIZONTAL: '<path d="M3 12h18M3 8v8M21 8v8"/>', GCVERTICAL: '<path d="M12 3v18M8 3h8M8 21h8"/>', GCTANGENT: '<path d="M3 20h18"/><circle cx="12" cy="13" r="7"/>', GCEQUAL: '<path d="M5 9h14M5 15h14"/>', GCSYMMETRIC: '<path d="M12 3v18" stroke-dasharray="3 2"/><path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>', AUTOCONSTRAIN: '<path d="M4 20h10V8M4 20V8h10"/><path d="M19 3v6M16 6h6"/>', DELCONSTRAINT: '<path d="M5 8h14M5 14h8M15 15l6 6M21 15l-6 6"/>', CONSTRAINTSETTINGS: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>', CONSTRAINTBAR: '<rect x="3" y="8" width="8" height="8"/><rect x="13" y="8" width="8" height="8"/>',
    MOVE: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
    COPY: '<rect x="8" y="8" width="12" height="12"/><path d="M4 16V4h12"/>',
    ROTATE: '<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M17 2v4h4"/>',
    SCALE: '<rect x="3" y="11" width="10" height="10"/><path d="M9 15L21 3M15 3h6v6"/>',
    MIRROR: '<path d="M12 2v20" stroke-dasharray="2 2"/><path d="M9 6L3 18h6zM15 6l6 12h-6z"/>',
    OFFSET: '<path d="M3 18C6 8 12 6 21 6M3 21C6 12 12 10 21 10"/>',
    TRIM: '<path d="M3 12h18M12 3v6"/><path d="M14 16l4 4M18 16l-4 4"/>',
    EXTEND: '<path d="M20 3v18M3 12h11" /><path d="M14 12h5" stroke-dasharray="2 2"/><path d="M16 9l3 3-3 3"/>',
    FILLET: '<path d="M4 20V12a8 8 0 0 1 8-8h8"/>',
    CHAMFER: '<path d="M4 20V10l6-6h10"/>',
    ERASE: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    EXPLODE: '<path d="M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3"/>',
    STRETCH: '<path d="M3 6h8v12H3M11 12h10M18 9l3 3-3 3"/>',
    ARRAYRECT: '<rect x="3" y="3" width="6" height="6"/><rect x="15" y="3" width="6" height="6"/><rect x="3" y="15" width="6" height="6"/><rect x="15" y="15" width="6" height="6"/>',
    ARRAYPOLAR: '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="4" r="2"/><circle cx="20" cy="12" r="2"/><circle cx="12" cy="20" r="2"/><circle cx="4" cy="12" r="2"/>',
    SPLINEDIT: '<path d="M3 17c3-10 6-10 9-3s6 7 9-6"/><path d="M3 17L6 6" stroke-dasharray="2 2"/><circle cx="3" cy="17" r="1.2"/><circle cx="6" cy="6" r="1.2"/>',
    FILL: '<path d="M4 4h16v16H4z"/><path d="M4 20L20 4v16z" fill="currentColor"/>',
    PEDIT: '<path d="M3 18l6-9 5 5 7-9"/><path d="M3 21l6-9 5 5 7-9" stroke-dasharray="2 2"/>',
    LENGTHEN: '<path d="M4 7v10M4 12h9"/><path d="M13 12h7" stroke-dasharray="2 2"/><path d="M17 9l3 3-3 3"/>', DIVIDE: '<path d="M3 17C8 3 15 21 21 7"/><circle cx="8" cy="10.5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="16" cy="13.3" r="1.4" fill="currentColor"/>', MEASURE: '<path d="M3 8h18"/><path d="M7 5v6M12 5v6M17 5v6"/><path d="M3 17h4M3 15v4M7 15v4"/>',
    OVERKILL: '<path d="M3 9h13M8 9h13" stroke-width="2.6"/><path d="M3 17h18"/>', PLOUTLINE: '<path d="M4 20V6h16v5H9v9z"/><path d="M6.5 20V8.5H20" stroke-dasharray="2 2"/>',
    BLEND: '<path d="M3 5h5M16 19h5"/><path d="M8 5c6 0 2 14 8 14" stroke-dasharray="3 2"/>',
    JOIN: '<path d="M3 17l6-10M15 7l6 10"/><path d="M9 7h6" stroke-dasharray="2 2"/>',
    BREAK: '<path d="M3 12h6M15 12h6"/><path d="M10 8l-2 8M16 8l-2 8"/>',
    MATCHPROP: '<path d="M4 20l7-7M13 3l8 8-6 2-4-4z"/>',
    DIMLINEAR: '<path d="M4 4v12M20 4v12M4 12h16M4 12l3-2M4 12l3 2M20 12l-3-2M20 12l-3 2"/>',
    DIMALIGNED: '<path d="M4 16L16 4M7 19L19 7M5 17l3-1M5 17l1-3M18 8l-3 1M18 8l-1 3"/>',
    XLINE: '<path d="M3 21L21 3" stroke-dasharray="5 2"/><circle cx="12" cy="12" r="1.6"/>', RAY: '<path d="M5 19L21 3"/><circle cx="5" cy="19" r="1.6"/>',
    MLINE: '<path d="M4 20V9h16M8 20v-7h12"/>', DONUT: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/>', REVCLOUD: '<path d="M6 17a3 3 0 0 1-1-5.500a3.200 3.200 0 0 1 4-4.500a3.500 3.500 0 0 1 6 0a3.200 3.200 0 0 1 4 4.500a3 3 0 0 1-1 5.500a3.500 3.500 0 0 1-6 .8a3.500 3.500 0 0 1-6-.8z"/>', WIPEOUT: '<path d="M4 7l12-3 4 9-9 7z" stroke-dasharray="3 2"/>', SOLID: '<path d="M4 19L9 5l11 3-3 11z" fill="currentColor"/>',
    ALIGN: '<path d="M4 20h16"/><path d="M6 16l8-10 4 3-6 7z"/>', ARRAYPATH: '<path d="M3 18C8 6 15 20 21 7"/><rect x="2" y="13" width="4" height="4"/><rect x="10" y="10" width="4" height="4"/><rect x="18" y="5" width="4" height="4"/>', REVERSE: '<path d="M4 9h15l-4-4M20 15H5l4 4"/>', NCOPY: '<rect x="3" y="3" width="12" height="12"/><circle cx="9" cy="9" r="3"/><circle cx="18" cy="18" r="3"/>',
    QSELECT: '<path d="M4 4h16l-6 8v7l-4-2v-5z"/>', FIND: '<circle cx="10" cy="10" r="6"/><path d="M15 15l6 6M8 12l2-5 2 5"/>', SELECTSIMILAR: '<circle cx="7" cy="8" r="3"/><circle cx="17" cy="8" r="3"/><path d="M6 15l12 0M12 14v7"/>', COUNT: '<path d="M5 6h3v12M12 7h8M12 12h8M12 17h8"/>', CUTCLIP: '<circle cx="6" cy="18" r="2.500"/><circle cx="18" cy="18" r="2.500"/><path d="M8 16L17 4M16 16L7 4"/>', COPYBASE: '<rect x="8" y="3" width="12" height="13"/><path d="M4 21v-6M1 18h6"/>', PASTEBLOCK: '<rect x="4" y="4" width="16" height="16"/><path d="M8 8h8v8H8z"/>', PASTEORIG: '<rect x="5" y="5" width="14" height="15"/><path d="M12 9v7M8.500 12.500h7"/>',
    DIMCONTINUE: '<path d="M3 6v12M12 6v12M21 6v12M3 10h18"/>', DIMBASELINE: '<path d="M4 4v16M12 12v8M20 4v16M4 8h16M4 15h8"/>', QDIM: '<path d="M3 5v9M9 5v9M15 5v9M21 5v9M3 8h18M6 19h12"/>', DIM: '<path d="M4 8v11M20 8v11M4 12h16M12 3v5M9.500 5.500h5"/>', DIMSPACE: '<path d="M4 5h16M4 12h16M4 19h16M12 6v5M12 13v5"/>', CENTERMARK: '<circle cx="12" cy="12" r="7"/><path d="M2 12h5M17 12h5M12 2v5M12 17v5M10 12h4M12 10v4"/>', CENTERLINE: '<path d="M5 4v16M19 4v16"/><path d="M12 2v7M12 11v2M12 15v7"/>',
    DIMRADIUS: '<circle cx="12" cy="12" r="8"/><path d="M12 12l6-5"/><path d="M18 7l-3 0M18 7l-1 3"/>',
    DIMDIAMETER: '<circle cx="12" cy="12" r="8"/><path d="M6 17L18 7"/>',
    DIMANGULAR: '<path d="M4 20L20 20M4 20L16 6"/><path d="M14 20a10 10 0 0 0-2-8"/>',
    DIMTOL: '<path d="M3 14h10M3 10v8M13 10v8"/><path d="M16 6h5M18.5 3.5v5M16 15h5" stroke-width="1.4"/>',
    TOLERANCE: '<rect x="2" y="7" width="20" height="10"/><path d="M8 7v10M16 7v10"/><circle cx="5" cy="12" r="1.8"/><path d="M2.5 12h5M5 9.5v5M10 12h4" stroke-width="1"/>',
    STACKUP: '<path d="M2 18h20M2 15v6M9 15v6M15 15v6M22 15v6"/><path d="M4 9h5M11 9h9M4 7v4M9 7v4M11 7v4M20 7v4" stroke-width="1.3"/><path d="M5 3h14" stroke-dasharray="2 2"/>',
    ISOFIT: '<rect x="3" y="4" width="7" height="16"/><rect x="13" y="7" width="7" height="10"/><path d="M1 12h22" stroke-dasharray="2 2"/>',
    NEWLAYOUT: '<rect x="3" y="5" width="18" height="14"/><path d="M14 14h7M14 14v5M17 9v-4" /><path d="M9 2v6M6 5h6" stroke-width="1.6"/>',
    TBSETUP: '<rect x="3" y="4" width="18" height="16"/><path d="M12 14h9M12 14v6M15 17h6"/>',
    VIEW: '<path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4"/><circle cx="12" cy="12" r="3"/>',
    PAGESETUP: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>',
    MVIEW: '<rect x="3" y="4" width="18" height="16"/><rect x="6" y="7" width="12" height="9" stroke-dasharray="2 1.5"/><circle cx="12" cy="11.5" r="2.5"/>',
    VPSCALE: '<rect x="3" y="4" width="18" height="16"/><path d="M7 15l3-6 3 6M15 10h3M15 14h3"/>',
    VPFULL: '<path d="M3 4h18v10h-8v6H3z"/><path d="M13 14h8v6h-8z" stroke-dasharray="2 2"/>',
    TITLEBLOCK: '<rect x="2" y="4" width="20" height="16"/><path d="M11 13h11M11 13v7M15 13v7M11 16.5h11"/>',
    TBEDIT: '<rect x="2" y="4" width="20" height="16"/><path d="M10 13h12M10 13v7"/><path d="M12 18l1-3 6-6 2 2-6 6z"/>',
    TBSAVE: '<rect x="2" y="4" width="14" height="12"/><path d="M7 12h9M7 12v4"/><path d="M19 11v9M15.5 16.5L19 20l3.5-3.5" stroke-width="1.6"/>',
    MSPACE: '<rect x="3" y="4" width="18" height="16"/><path d="M8 15l4-6 4 6z"/>',
    MODEL: '<path d="M4 19l8-14 8 14z"/><path d="M8 19l4-7 4 7"/>',
    DIMSTYLE: '<path d="M4 18h16M4 14v8M20 14v8"/><circle cx="12" cy="7" r="3"/>',
    DIMTEDIT: '<path d="M4 18h16M4 14v8M20 14v8"/><path d="M9 4h6M12 4v7"/><path d="M4 8h3M4 8l1.5-1.5M4 8l1.5 1.5M20 8h-3M20 8l-1.5-1.5M20 8l-1.5 1.5"/>',
    DIMOVERRIDE: '<path d="M4 18h16M4 14v8M20 14v8"/><path d="M9 11l1-3 5-5 2 2-5 5z"/>',
    STYLE: '<path d="M5 20L11 4h2l6 16M8 13h8"/>',
    GROUP: '<rect x="3" y="3" width="18" height="18" rx="2" stroke-dasharray="3 2"/><rect x="6" y="6" width="5" height="5"/><circle cx="15.5" cy="15.5" r="2.5"/>',
    UNGROUP: '<rect x="6" y="6" width="5" height="5"/><circle cx="15.5" cy="15.5" r="2.5"/><path d="M3 3l18 18"/>',
    LAYER: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    ZOOMEXT: '<circle cx="10" cy="10" r="6"/><path d="M15 15l6 6M7 10h6M10 7v6"/>',
    ZOOMWIN: '<rect x="3" y="3" width="10" height="8" stroke-dasharray="2 2"/><circle cx="14" cy="14" r="5"/><path d="M18 18l4 4"/>',
    ZOOMPREV: '<circle cx="12" cy="12" r="6"/><path d="M17 17l4 4M9 12h6"/>',
    REGEN: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
    DIST: '<path d="M3 17h18M3 13v8M21 13v8"/><path d="M5 9l2-4 2 4M15 5v4"/>',
    AREA: '<path d="M4 18l4-12 12 3-3 9z" fill="currentColor" fill-opacity=".2"/>',
    LIST: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    NEW: '<path d="M6 2h8l5 5v15H6z"/><path d="M14 2v5h5"/>',
    OPEN: '<path d="M3 6h6l2 2h10v11H3z"/>',
    SAVE: '<path d="M4 4h13l3 3v13H4z"/><path d="M8 4v5h8V4M8 20v-6h8v6"/>',
    SAVEAS: '<path d="M4 4h13l3 3v13H4z"/><path d="M8 4v5h8V4"/><path d="M10 17h6M13 14v6"/>',
    EXPORT: '<path d="M12 3v12M7 8l5-5 5 5M4 15v6h16v-6"/>',
    PNGOUT: '<rect x="3" y="5" width="18" height="14"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="16" cy="9" r="1.5"/>',
    PUBLISH: '<path d="M7 3h8l4 4v6"/><path d="M15 3v4h4"/><path d="M4 7v14h11"/><path d="M14 17h7m-3-3 3 3-3 3"/>',
    PLOT: '<path d="M6 9V3h12v6M6 18H3v-9h18v9h-3M6 14h12v7H6z"/>',
    UNDO: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    REDO: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
    TEMPLATE: '<rect x="3" y="3" width="18" height="18"/><path d="M3 9h18M9 9v12"/>',
    HELP: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/>',
    OSNAP: '<rect x="8" y="8" width="8" height="8"/><path d="M12 2v6M12 16v6M2 12h6M16 12h6"/>',
    HATCH: '<rect x="3" y="3" width="18" height="18"/><path d="M3 11l8-8M3 19L19 3M11 21l10-10M5 21l16-16" stroke-width="1"/>',
    GRADIENT: '<defs><linearGradient id="icg" x1="0" x2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".1"/><stop offset="1" stop-color="currentColor" stop-opacity=".9"/></linearGradient></defs><rect x="3" y="3" width="18" height="18" fill="url(#icg)"/>',
    BLOCK: '<rect x="3" y="3" width="8" height="8"/><circle cx="17" cy="7" r="4"/><path d="M3 21l4-7 4 7zM14 14h7v7h-7z"/>',
    INSERT: '<rect x="9" y="3" width="12" height="12" stroke-dasharray="2 2"/><path d="M3 21l8-8M11 13H6M11 13v5"/>',
    BLOCKLIB: '<path d="M4 4h6v16H4zM10 4h5v16h-5zM15 5l4-1 3 15-4 1z"/>',
    DCCONVERT: '<path d="M3 4v7M13 4v7M3 7h10"/><rect x="11" y="15" width="10" height="6"/><path d="M4 14v4h4M6.5 16l2 2-2 2"/>',
    ULAYERS: '<path d="M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
    IMAGEATTACH: '<path d="M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6"/><circle cx="15.5" cy="9" r="1.5"/>', PDFATTACH: '<path d="M6 3h9l4 4v14H6zM15 3v4h4"/><path d="M9 17c3-1 5-5 4-8-2 0-1 6 4 6"/>', IMAGECLIP: '<path d="M7 3v14h14M3 7h14v14"/><circle cx="12" cy="12" r="2"/>',
    XATTACH: '<path d="M4 4h9l4 4v5M4 4v16h7M17 15v6M14 18h6"/>', XCLIP: '<path d="M7 3v14h14M3 7h14v14"/>', XBIND: '<path d="M4 5h10v14H4zM21 12h-9M15 9l-3 3 3 3"/>', XDETACH: '<path d="M4 4h9l4 4v5M4 4v16h7M14 18h6"/>',
    XREF: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
    PURGE: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
    BEDIT: '<rect x="3" y="3" width="12" height="12"/><path d="M13 21l1-4 7-7 3 3-7 7z"/>',
    REFEDIT: '<rect x="3" y="8" width="11" height="11" stroke-dasharray="2 2"/><path d="M12 15l1-4 7-7 3 3-7 7z"/>',
    BCLOSE: '<rect x="3" y="3" width="18" height="18"/><path d="M8 12l3 3 5-6"/>',
    ATTDEF: '<path d="M4 6h10M9 6v12"/><rect x="13" y="12" width="8" height="8"/><path d="M15 16h4"/>',
    ATTEDIT: '<path d="M4 6h10M9 6v12"/><path d="M13 21l1-3 6-6 2 2-6 6z"/>',
    WBLOCK: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><rect x="9" y="11" width="6" height="6"/>',
    ATTDISP: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    TABLE: '<rect x="3" y="4" width="18" height="16"/><path d="M3 9h18M3 14.5h18M9 9v11M15 9v11"/>',
    TABLEDIT: '<path d="M21 11V4H3v16h8M3 9h18M9 9v11M3 14.5h9"/><path d="M13 20l1-3 6-6 2 2-6 6z"/>',
    UCS: '<path d="M5 20V5M5 20h15"/><path d="M2.5 8L5 4l2.5 4M17 17.5l4 2.5-4 2.5"/><circle cx="5" cy="20" r="1.6"/>',
    PLAN: '<rect x="3" y="3" width="18" height="18" stroke-dasharray="2 2"/><path d="M7 7v10h10"/><path d="M5 9l2-2.5L9 9M15 15l2.5 2-2.5 2"/>',
    UCSMAN: '<path d="M4 20V7M4 20h12"/><path d="M2 9.5L4 6l2 3.5M13.5 18l3.5 2-3.5 2"/><path d="M11 5h10M11 9h10M11 13h7"/>',
    DATALINK: '<rect x="3" y="4" width="11" height="16"/><path d="M3 9h11M3 14h11M8 4v16"/><path d="M16 9h2a3 3 0 0 1 0 6h-2M19 12h-5"/>',
    DATALINKUPDATE: '<rect x="3" y="4" width="11" height="16"/><path d="M3 9h11M3 14h11M8 4v16"/><path d="M21 12a4 4 0 1 1-1.5-3.1M20 5v4h-4"/>',
    FIELD: '<rect x="3" y="6" width="18" height="12" stroke-dasharray="2 2"/><path d="M9 16V8h6M9 12h4"/>',
    TABLESTYLE: '<rect x="3" y="4" width="18" height="16"/><path d="M3 9h18M9 9v5M3 14h7"/><path d="M12 20l1-3 6-6 2 2-6 6z"/>',
    UPDATEFIELD: '<path d="M20 12a8 8 0 1 1-2.5-5.8M20 3v4h-4"/><path d="M9 15V9h5M9 12h4"/>',
    ATTEXT: '<rect x="3" y="4" width="18" height="16"/><path d="M3 9h18M3 14h18M9 4v16"/>',
    BPARAMETER: '<path d="M3 12h18M6 9l-3 3 3 3M18 9l3 3-3 3"/><circle cx="12" cy="12" r="2"/>',
    BVSTATE: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    BVHIDE: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><path d="M4 4l16 16"/>',
    BVSHOW: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="1.5"/>',
    DYNPROP: '<path d="M4 20h16M7 16l5-12 5 12M9 12h6"/>',
    PROPERTIES: '<rect x="4" y="3" width="16" height="18"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  };
  const icon = (k) => `<svg viewBox="0 0 24 24">${IC[k] || IC.HELP}</svg>`;

  Object.assign(IC, { // biểu tượng thêm cho ribbon kiểu AutoCAD
    INSERTVIEW: '<rect x="2" y="3" width="9" height="8"/><rect x="11" y="11" width="11" height="10"/><path d="M7 11v5h4M9 14l2 2-2 2"/>',
    VPLOCK: '<rect x="3" y="3" width="18" height="18"/><rect x="8" y="11" width="8" height="6"/><path d="M10 11V9a2 2 0 0 1 4 0v2"/>',
    UNION: '<path d="M14.9 7.1A6 6 0 1 0 9.1 16.9 6 6 0 1 0 14.9 7.1z" fill="currentColor" fill-opacity=".25"/>',
    SUBTRACT: '<path d="M14.9 7.1A6 6 0 1 0 9.1 16.9 6 6 0 0 1 14.9 7.1z" fill="currentColor" fill-opacity=".25"/><circle cx="15" cy="15" r="6" stroke-dasharray="2 2"/>',
    INTERSECT: '<circle cx="9" cy="9" r="6" stroke-dasharray="2 2"/><circle cx="15" cy="15" r="6" stroke-dasharray="2 2"/><path d="M14.9 9.1A6 6 0 0 0 9.1 14.9 6 6 0 0 0 14.9 9.1z" fill="currentColor" fill-opacity=".35"/>',
    BOUNDARY: '<path d="M3 7h18M3 18h18M6 3v18M18 3v18" stroke-opacity=".45"/><path d="M6 7h12v11H6z" fill="currentColor" fill-opacity=".2"/><path d="M12 10v5M9.500 12.500h5"/>',
    MASSPROP: '<path d="M4 5h13l3 14H4z" fill="currentColor" fill-opacity=".15"/><circle cx="11" cy="12" r="3"/><path d="M11 7v10M6 12h10"/>',
    REGION: '<path d="M4 6l7-3 9 4-2 11-10 3-5-7z" fill="currentColor" fill-opacity=".2"/><circle cx="11" cy="11" r="3"/>',
    LAYOFF: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5V16h8v-2.5A6 6 0 0 0 12 3z"/><path d="M4 4l16 16"/>',
    LAYON: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5V16h8v-2.5A6 6 0 0 0 12 3z"/>',
    HIDEOBJECTS: '<path d="M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6z"/><path d="M4 20L20 4"/>',
    ISOLATEOBJECTS: '<path d="M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="3"/>',
    UNISOLATEOBJECTS: '<path d="M2 9s3-5 10-5 10 5 10 5-3 5-10 5S2 9 2 9z"/><circle cx="12" cy="9" r="2"/><path d="M6 20h12M9 17l-3 3 3 3"/>',
    LAYISO: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5" stroke-dasharray="2 2"/>',
    LAYUNISO: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 17l9 5 9-5"/>',
    LAYFRZ: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"/><path d="M9 4l3 2 3-2M9 20l3-2 3 2"/>',
    LAYTHW: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"/><circle cx="12" cy="12" r="9" stroke-dasharray="2 3"/>',
    LAYLCK: '<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    LAYULK: '<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
    LAYMCUR: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/><path d="M17 15l4 4-2 0 1 3-1 .5-1.5-3-1.5 1.5z" fill="currentColor"/>',
    LAYMCH: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M8 17h9l-3-3M16 21H7l3-3"/>',
    PASTECLIP: '<rect x="5" y="4" width="14" height="17" rx="1"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="M9 11h6M9 15h6"/>',
    COPYCLIP: '<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M4 16V4h12"/>',
    SELECTALL: '<rect x="3" y="3" width="18" height="18" stroke-dasharray="3 2"/><path d="M9 12l2 2 4-4"/>',
    UNITS: '<path d="M3 17h18v4H3zM6 17v-2M9 17v-3M12 17v-2M15 17v-3M18 17v-2"/><path d="M8 4h8M12 4v8"/>',
    LTSCALE: '<path d="M3 8h4M10 8h4M17 8h4"/><path d="M3 16h8M14 16h7"/>',
    RECOVER: '<path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v5h5"/><path d="M12 8v4l3 2"/>',
    DWGSETUP: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
    PATLOAD: '<rect x="3" y="3" width="18" height="18"/><path d="M3 9l6-6M3 15l12-12M3 21L21 3M9 21l12-12M15 21l6-6"/>',
    LANGUAGE: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    WEBGL: '<path d="M4 6l8-4 8 4v12l-8 4-8-4z"/><path d="M4 6l8 4 8-4M12 10v12"/>',
    PSPACE: '<rect x="4" y="3" width="16" height="18"/><path d="M8 16h8M8 13h8"/>',
    VPCLIP: '<rect x="3" y="3" width="18" height="18"/><path d="M8 8l8 8M16 8l-8 8"/>',
    VPLAYER: '<rect x="3" y="3" width="18" height="18"/><path d="M12 7l6 3-6 3-6-3z"/><path d="M6 13l6 3 6-3"/>',
    VPROTATE: '<rect x="3" y="3" width="18" height="18"/><path d="M8 12a4 4 0 1 1 1.2 2.8"/><path d="M8 16v-3h3"/>',
    DONATE: '<path d="M12 21s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 10c0 6-8 11-8 11z"/>',
    LAYOUT: '<rect x="3" y="4" width="18" height="16"/><path d="M3 8h18M9 8v12"/>',
    BATTMAN: '<rect x="3" y="4" width="18" height="16"/><path d="M7 9h4M7 13h4M7 17h4M14 9h3M14 13h3M14 17h3"/>',
    ATTSYNC: '<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>',
  });

  /* Ribbon theo bố cục AutoCAD: mỗi nhóm có nút lớn (big) rồi lưới nút nhỏ 3 hàng (sm); 'custom' là nhóm tự dựng (layer, thuộc tính) */
  const RIBBON = {
    home: [
      { t: 'Vẽ', big: [['LINE', 'Line'], ['PLINE', 'Polyline'], ['CIRCLE', 'Circle'], ['ARC', 'Arc']], sm: [['RECTANG', 'Rectangle'], ['POLYGON', 'Polygon'], ['ELLIPSE', 'Ellipse'], ['HATCH', 'Hatch'], ['GRADIENT', 'Gradient'], ['SPLINE', 'Spline'], ['POINT', 'Point'], ['DIVIDE', 'Divide'], ['MEASURE', 'Measure Points'], ['REGION', 'Region'], ['BOUNDARY', 'Boundary'], ['MLINE', 'Multiline'], ['XLINE', 'XLine'], ['REVCLOUD', 'Revision Cloud'], ['WIPEOUT', 'Wipeout']] },
      { t: 'Vùng', sm: [['UNION', 'Union'], ['SUBTRACT', 'Subtract'], ['INTERSECT', 'Intersect']] },
      { t: 'Hiệu chỉnh', sm: [['MOVE', 'Move'], ['COPY', 'Copy'], ['STRETCH', 'Stretch'], ['ROTATE', 'Rotate'], ['MIRROR', 'Mirror'], ['SCALE', 'Scale'], ['TRIM', 'Trim'], ['EXTEND', 'Extend'], ['LENGTHEN', 'Lengthen'], ['OFFSET', 'Offset'], ['FILLET', 'Fillet'], ['CHAMFER', 'Chamfer'], ['ARRAYRECT', 'Array'], ['ERASE', 'Erase'], ['EXPLODE', 'Explode'], ['ARRAYPOLAR', 'Polar Array'], ['JOIN', 'Join'], ['OVERKILL', 'Overkill'], ['BLEND', 'Blend'], ['BREAK', 'Break'], ['PEDIT', 'Edit Polyline'], ['PLOUTLINE', 'Polyline Outline'], ['SPLINEDIT', 'Edit Spline'], ['ALIGN', 'Align']] },
      { t: 'Chú thích', big: [['MTEXT', 'Text'], ['DIMLINEAR', 'Dimension']], sm: [['TEXT', 'Single Line'], ['TABLE', 'Table'], ['MLEADER', 'Multileader'], ['DIMALIGNED', 'Aligned'], ['DIMANGULAR', 'Angular'], ['DIMSTYLE', 'Dim Style'], ['STYLE', 'Text Style']] },
      { t: 'Layer', big: [['LAYER', 'Layer Properties']], custom: 'layers' },
      { t: 'Khối', big: [['INSERT', 'Insert']], sm: [['BLOCK', 'Create'], ['BEDIT', 'Edit'], ['ATTEDIT', 'Edit Attributes']] },
      { t: 'Thuộc tính', big: [['MATCHPROP', 'Match Properties']], custom: 'props' },
      { t: 'Tiện ích', big: [['DIST', 'Measure']], sm: [['AREA', 'Area'], ['LIST', 'List'], ['ID', 'ID Point'], ['MASSPROP', 'Mass Properties'], ['QSELECT', 'Quick Select'], ['FIND', 'Find Text']] },
      { t: 'Nhóm', sm: [['GROUP', 'Group'], ['UNGROUP', 'Ungroup']] },
      { t: 'Bộ nhớ tạm', big: [['PASTECLIP', 'Paste']], sm: [['CUTCLIP', 'Cut'], ['COPYCLIP', 'Copy Clip'], ['SELECTALL', 'Select All']] },
      { t: 'Hiển thị', sm: [['ZOOMEXT', 'Extents'], ['ZOOMWIN', 'Window'], ['ZOOMPREV', 'Previous'], ['UCS', 'UCS'], ['PLAN', 'Plan'], ['ISOLATEOBJECTS', 'Isolate'], ['HIDEOBJECTS', 'Hide Objects'], ['UNISOLATEOBJECTS', 'End Isolation']] },
    ],
    insert: [
      { t: 'Khối', big: [['INSERT', 'Insert'], ['BLOCKLIB', 'Thư viện']], sm: [['BLOCK', 'Create Block'], ['WBLOCK', 'Write Block']] },
      { t: 'Định nghĩa khối', big: [['BEDIT', 'Block Editor']], sm: [['REFEDIT', 'Edit Reference'], ['BCLOSE', 'Close Editor'], ['PURGE', 'Purge'], ['XREF', 'Xref']] },
      { t: 'Tham chiếu', big: [['XATTACH', 'Attach']], sm: [['XCLIP', 'Clip'], ['XBIND', 'Bind'], ['XDETACH', 'Detach'], ['IMAGEATTACH', 'Ảnh'], ['PDFATTACH', 'PDF'], ['ULAYERS', 'Lớp PDF'], ['IMAGECLIP', 'Cắt ảnh']] },
      { t: 'Thuộc tính khối', big: [['ATTDEF', 'Define Attributes']], sm: [['ATTEDIT', 'Edit Attributes'], ['BATTMAN', 'Manage'], ['ATTSYNC', 'Synchronize'], ['ATTDISP', 'Display'], ['ATTEXT', 'Extract']] },
      { t: 'Khối động', big: [['BPARAMETER', 'Parameter']], sm: [['BVSTATE', 'Visibility State'], ['BVHIDE', 'Hide'], ['BVSHOW', 'Show'], ['DYNPROP', 'Set Parameter']] },
      { t: 'Nhập', big: [['OPEN', 'Mở DXF/DWG']] },
    ],
    annotate: [
      { t: 'Chữ', big: [['MTEXT', 'Multiline Text']], sm: [['TEXT', 'Single Line'], ['TEXTEDIT', 'Edit'], ['STYLE', 'Text Style']] },
      { t: 'Bảng', big: [['TABLE', 'Table']], sm: [['TABLEDIT', 'Edit Table'], ['TABLESTYLE', 'Table Style'], ['FIELD', 'Field'], ['UPDATEFIELD', 'Update Fields'], ['DATALINK', 'Data Link'], ['DATALINKUPDATE', 'Update Link']] },
      { t: 'Đường dẫn', big: [['MLEADER', 'Multileader']], sm: [['LEADER', 'Leader'], ['MLEADEREDIT', 'Edit Leaders'], ['MLEADERALIGN', 'Align'], ['MLEADERCOLLECT', 'Collect'], ['DIMBREAK', 'Break'], ['MLEADERSTYLE', 'Leader Style']] },
      { t: 'Kích thước', big: [['DIMLINEAR', 'Linear']], sm: [['DIMALIGNED', 'Aligned'], ['DIMANGULAR', 'Angular'], ['DIMRADIUS', 'Radius'], ['DIMDIAMETER', 'Diameter'], ['DIMCONTINUE', 'Continue'], ['DIMBASELINE', 'Baseline'], ['QDIM', 'Quick Dim'], ['DIM', 'Dim'], ['DIMSPACE', 'Adjust Space'], ['DIMSTYLE', 'Dim Style'], ['DIMTEDIT', 'Text Edit'], ['DIMBREAK', 'Break'], ['DIMOVERRIDE', 'Override']] },
      { t: 'Đường tâm', big: [['CENTERMARK', 'Center Mark']], sm: [['CENTERLINE', 'Centerline']] },
      { t: 'Dung sai', big: [['TOLERANCE', 'GD&T']], sm: [['DIMTOL', 'Dung sai KT'], ['ISOFIT', 'Lắp ghép ISO'], ['STACKUP', 'Chuỗi KT']] },
      { t: 'Mẫu chuyên ngành', big: [['TPL_MECH', 'Cơ khí', 'TEMPLATE'], ['TPL_ARCH', 'Xây dựng', 'TEMPLATE'], ['TPL_ELEC', 'Điện', 'TEMPLATE']] },
    ],
    param: [
      { t: 'Ràng buộc hình học', big: [['AUTOCONSTRAIN', 'Tự gắn']], sm: [['GCCOINCIDENT', 'Trùng điểm'], ['GCCOLLINEAR', 'Thẳng hàng'], ['GCCONCENTRIC', 'Đồng tâm'], ['GCFIX', 'Cố định'], ['GCPARALLEL', 'Song song'], ['GCPERPENDICULAR', 'Vuông góc'], ['GCHORIZONTAL', 'Ngang'], ['GCVERTICAL', 'Đứng'], ['GCTANGENT', 'Tiếp tuyến'], ['GCSYMMETRIC', 'Đối xứng'], ['GCSMOOTH', 'Làm trơn'], ['GCEQUAL', 'Bằng nhau']] },
      { t: 'Ràng buộc kích thước', big: [['DCLINEAR', 'Thẳng góc']], sm: [['DCALIGNED', 'Hai điểm'], ['DCANGULAR', 'Góc'], ['DCRADIUS', 'Bán kính'], ['DCDIAMETER', 'Đường kính'], ['DCCONVERT', 'Đổi từ kích thước'], ['PARAMETERS', 'Tham số'], ['BTABLE', 'Bảng thuộc tính']] },
      { t: 'Quản lý ràng buộc', big: [['DELCONSTRAINT', 'Xoá ràng buộc']], sm: [['CONSTRAINTBAR', 'Hiện/ẩn ký hiệu'], ['CONSTRAINTINFER', 'Tự suy ra'], ['CONSTRAINTSETTINGS', 'Thiết lập']] },
    ],
    view: [
      { t: 'Thu phóng', big: [['ZOOMEXT', 'Extents'], ['ZOOMWIN', 'Window']], sm: [['ZOOMPREV', 'Previous'], ['REGEN', 'Regen']] },
      { t: 'Hệ toạ độ', big: [['UCS', 'UCS']], sm: [['UCSMAN', 'Named UCS'], ['PLAN', 'Plan View']] },
      { t: 'Khung nhìn', big: [['INSERTVIEW', 'Insert View'], ['MVIEW', 'Khung nhìn']], sm: [['VPLOCK', 'Khoá KN'], ['VPSCALE', 'Tỉ lệ KN'], ['VPFULL', 'Mở rộng KN'], ['MSPACE', 'Sửa trong KN'], ['VPCLIP', 'Cắt KN'], ['VPLAYER', 'Layer KN'], ['VPROTATE', 'Xoay KN']] },
      { t: 'Bảng', big: [['PROPERTIES', 'Properties'], ['LAYER', 'Layers']], sm: [['OSNAP', 'Osnap'], ['FILL', 'Phần tô'], ['SPLFRAME', 'Khung spline'], ['WEBGL', 'Vẽ GPU'], ['HELP', 'Lệnh']] },
    ],
    layout: [
      { t: 'Layout', big: [['NEWLAYOUT', 'Layout mới'], ['PAGESETUP', 'Thiết lập trang']], sm: [['TBSETUP', 'Trang & khung tên'], ['MODEL', 'Model'], ['PSPACE', 'Giấy'], ['TITLEBLOCK', 'Khung tên'], ['TBEDIT', 'Sửa ô KT'], ['TBSAVE', 'Lưu mẫu KT']] },
      { t: 'Khung nhìn', big: [['INSERTVIEW', 'Insert View'], ['MVIEW', 'Khung nhìn']], sm: [['VPLOCK', 'Khoá KN'], ['VPSCALE', 'Tỉ lệ KN'], ['VPFULL', 'Mở rộng KN'], ['MSPACE', 'Sửa trong KN'], ['VPCLIP', 'Cắt KN'], ['VPLAYER', 'Layer KN'], ['VPROTATE', 'Xoay KN']] },
    ],
    manage: [
      { t: 'Dọn dẹp', big: [['PURGE', 'Purge'], ['RECOVER', 'Recover']], sm: [['DWGPROPS', 'Thuộc tính tệp']] },
      { t: 'Bản vẽ', big: [['UNITS', 'Units'], ['DWGSETUP', 'Thiết lập']], sm: [['LTSCALE', 'Tỉ lệ đường'], ['PATLOAD', 'Nạp mẫu tô'], ['OSNAP', 'Osnap']] },
      { t: 'Ứng dụng', big: [['OPTIONS', 'Tuỳ chọn']], sm: [['LANGUAGE', 'Ngôn ngữ'], ['FILEASSOC', 'Gắn tệp'], ['HELP', 'Lệnh']] },
    ],
    output: [
      { t: 'In', big: [['PLOT', 'Plot'], ['PUBLISH', 'In loạt PDF']], sm: [['PREVIEW', 'Xem trước'], ['VIEW', 'Khung nhìn đặt tên'], ['STYLESMANAGER', 'Bảng nét in'], ['PAGESETUP', 'Thiết lập trang']] },
      { t: 'Xuất', big: [['EXPORT', 'SVG'], ['PNGOUT', 'PNG']], sm: [['SAVEAS', 'Lưu thành']] },
    ],
  };
  // Thanh truy cập nhanh (như Quick Access Toolbar của AutoCAD)
  const QAT = [['NEW', 'Mới'], ['OPEN', 'Mở'], ['SAVE', 'Lưu'], ['SAVEAS', 'Lưu thành'], ['PLOT', 'In'], ['UNDO', 'Undo'], ['REDO', 'Redo']];
  // Công cụ layer nhanh: hàng trên / hàng dưới hộp layer (như panel Layers của AutoCAD)
  const LAYTOOLS = [[['LAYOFF', 'Tắt layer'], ['LAYISO', 'Cô lập layer'], ['LAYFRZ', 'Đóng băng layer'], ['LAYLCK', 'Khoá layer'], ['LAYMCUR', 'Đặt làm hiện hành']],
    [['LAYON', 'Bật mọi layer'], ['LAYUNISO', 'Bỏ cô lập'], ['LAYTHW', 'Rã băng mọi layer'], ['LAYULK', 'Mở khoá layer'], ['LAYMCH', 'Chuyển sang layer']]];
  const SPECIAL = { BLOCKLIB: null, ZOOMEXT: 'ZOOM E', ZOOMWIN: 'ZOOM W', ZOOMPREV: 'ZOOM P', TPL_MECH: 'TEMPLATE M', TPL_ARCH: 'TEMPLATE A', TPL_ELEC: 'TEMPLATE E' };

  /** Các màu của biến DIMCLRD, DIMCLRE, DIMCLRT */
  const FILLS = [[0, 'Không'], [1, 'Màu nền bản vẽ'], [2, 'Màu riêng']];
  const dimCols = () => [[0, 'ByBlock'], [256, 'ByLayer'], ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => [i, `■ Màu ${i}`])];
  /** Chữ trắng trong ô soạn: bảng màu sáng thì hiện đen (như trên giấy) */
  const uiInk = (c) => (/^#f{6}$/i.test(c) && CAD.app && CAD.Options.themeOf(CAD.app.opt) === 'light' ? '#000000' : c);
  CAD.uiInk = uiInk;
  class UI {
    constructor(app) { this.app = app; this.tab = 'home'; }

    init() {
      document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t)); this.tab = t.dataset.tab; this.buildRibbon();
      }));
      this.buildRibbon();
      $('#propsClose').addEventListener('click', () => this.toggleProps(false));
      $('#layersOpen').addEventListener('click', () => this.layerDialog());
      this.refreshAll(); this.refreshSpaceTabs();
    }
    run(cmd) { if (cmd === 'BLOCKLIB') { this.blockDialog(); return; } if (cmd === 'PASTECLIP') { this.app.pasteClip(); this.app.focusCanvas(); return; } if (cmd === 'COPYCLIP') { this.app.copyClip(); this.app.focusCanvas(); return; } if (cmd === 'SELECTALL' && !this.app.cmd) { this.app.selectAll(); this.app.focusCanvas(); return; } if (cmd === 'NEWLAYOUT') { this.quickLayout(); return; } if (cmd === 'TOLERANCE' && !this.app.cmd) { this.tolDialog(); return; } const s = SPECIAL[cmd]; if (s) this.app.runScript(s); else this.app.runCommand(cmd); this.app.focusCanvas(); }

    tbtn(cmd, label, cls, ic) {
      const def = CAD.Commands.COMMANDS[cmd];
      const b = h('button', { class: 'tb ' + cls, title: `${label} (${cmd}${def ? ' — ' + def.desc : ''})`, html: icon(ic || cmd) + (cls === 'ic' ? '' : `<span>${esc(label)}</span>`) });
      b.addEventListener('click', () => this.run(cmd)); return b;
    }
    buildRibbon() {
      const dl = $("#isoClasses"); if (dl && !dl.children.length) [...CAD.ISO286.HOLE_CLASSES, ...CAD.ISO286.SHAFT_CLASSES, ...CAD.ISO286.COMMON_FITS.map((f) => f[0])].forEach((c) => dl.append(h("option", { value: c })));
      const qat = $('#qat'); if (qat && !qat.children.length) for (const [cmd, label] of QAT) qat.append(this.tbtn(cmd, label, 'ic'));
      const root = $('#panels'); root.innerHTML = '';
      for (const g of RIBBON[this.tab] || RIBBON.home) {
        const grp = h('div', { class: 'grp' }); const btns = h('div', { class: 'btns' });
        for (const [cmd, label, ic] of g.big || []) btns.append(this.tbtn(cmd, label, 'lg', ic));
        if (g.custom === 'props') btns.append(this.propsControls());
        if (g.custom === 'layers') btns.append(this.layerControls());
        if (g.sm) { const sm = h('div', { class: 'small' }); for (const [cmd, label, ic] of g.sm) sm.append(this.tbtn(cmd, label, 'sm', ic)); btns.append(sm); }
        grp.append(btns, h('div', { class: 'title' }, g.t)); root.append(grp);
      }
      setTimeout(() => this.refreshRibbonProps(), 0);
      this.fitRibbon();
      if (!this._fitOn) { this._fitOn = true; window.addEventListener('resize', () => { clearTimeout(this._fitT); this._fitT = setTimeout(() => this.fitRibbon(), 80); }); }
    }
    // Thiếu chỗ thì thu gọn nhóm từ phải sang trái như AutoCAD: nút nhỏ bỏ chữ, rồi nút lớn bỏ chữ
    fitRibbon() {
      const root = $('#panels'); if (!root || !root.clientWidth) return; const gs = [...root.children];
      gs.forEach((g) => g.classList.remove('cmp', 'cmp2'));
      // từ phải sang trái; Vẽ rồi Hiệu chỉnh (dùng nhiều nhất) thu gọn sau cùng
      const rest = gs.map((g, i) => i).reverse().filter((i) => i > 1 || gs.length <= 2);
      const steps = [...rest.map((i) => [i, 'cmp']), ...rest.map((i) => [i, 'cmp2']), [0, 'cmp'], [1, 'cmp'], [1, 'cmp2'], [0, 'cmp2']];
      for (const [i, cls] of steps) { if (root.scrollWidth <= root.clientWidth + 1) return; if (gs[i]) gs[i].classList.add(cls); }
    }
    layerControls() { // panel Layers kiểu AutoCAD: hàng biểu tượng, hộp layer hiện hành, hàng biểu tượng
      const wrap = h('div', { class: 'laypanel' });
      const row = (tools) => { const r = h('div', { class: 'icrow' }); for (const [cmd, label] of tools) r.append(this.tbtn(cmd, label, 'ic')); return r; };
      const sel = h('select', { id: 'rbLayer', 'data-noi18n': true });
      sel.addEventListener('change', () => this.applyProp('layer', sel.value));
      wrap.append(row(LAYTOOLS[0]), sel, row(LAYTOOLS[1])); return wrap;
    }
    applyProp(field, val) {
      const d = this.app.doc; const sel = [...this.app.selection];
      if (sel.length) {
        this.app.commit('PROPS', () => { for (const id of sel) { const e = d.get(id); if (e && d.isEditable(e)) e[field] = val; } });
      } else {
        if (field === 'layer') { d.curLayer = val; } else if (field === 'color') d.curColor = val; else if (field === 'lt') d.curLt = val; else d.curLw = val;
        this.refreshAll();
      }
      this.app.focusCanvas();
    }
    propsControls() { // panel Properties kiểu AutoCAD: màu, bề dày, kiểu đường
      const wrap = h('div', { class: 'proppanel' });
      const colorSel = h('select', { id: 'rbColor', title: 'Màu' });
      const lwSel = h('select', { id: 'rbLw', title: 'Bề dày' });
      const ltSel = h('select', { id: 'rbLt', title: 'Kiểu đường' });
      wrap.append(colorSel, lwSel, ltSel);
      colorSel.addEventListener('change', () => { if (colorSel.value === 'MORE') { this.aciPicker((c) => this.applyProp('color', c)); return; } this.applyProp('color', colorSel.value === 'BYLAYER' ? 'BYLAYER' : +colorSel.value); });
      ltSel.addEventListener('change', () => this.applyProp('lt', ltSel.value));
      lwSel.addEventListener('change', () => this.applyProp('lw', +lwSel.value));
      return wrap;
    }
    colorOptions(sel, cur, withByLayer = true) {
      sel.innerHTML = '';
      if (withByLayer) sel.append(h('option', { value: 'BYLAYER' }, 'ByLayer'));
      for (let i = 1; i <= 9; i++) sel.append(h('option', { value: i, style: `color:${CAD.ACI[i]}` }, `■ ${i} ${CAD.aciName[i]}`));
      if (typeof cur === 'number' && cur > 9) sel.append(h('option', { value: cur, style: `color:${CAD.ACI[cur]}` }, `■ Màu ${cur}`));
      if (cur === '*VARIES*') sel.append(h('option', { value: '*VARIES*' }, '*Khác nhau*'));
      sel.append(h('option', { value: 'MORE' }, 'Chọn màu khác…'));
      sel.value = String(cur);
    }
    ltOptions(sel, cur, withByLayer = true) {
      sel.innerHTML = '';
      if (withByLayer) sel.append(h('option', { value: 'BYLAYER' }, 'ByLayer'));
      for (const [k, v] of Object.entries(CAD.LINETYPES)) sel.append(h('option', { value: k }, `${k} — ${v.desc}`));
      if (cur === 'BYBLOCK') sel.append(h('option', { value: 'BYBLOCK' }, 'ByBlock'));
      if (cur === '*VARIES*') sel.append(h('option', { value: '*VARIES*' }, '*Khác nhau*'));
      sel.value = cur;
    }
    /** Danh sách độ trong suốt (%): cur = số | 'BYBLOCK' | undefined (theo layer) | '*VARIES*' */
    trOptions(sel, cur, byLayer = true) {
      sel.innerHTML = ''; if (byLayer) sel.append(h('option', { value: 'BYLAYER' }, 'ByLayer'), h('option', { value: 'BYBLOCK' }, 'ByBlock'));
      const L = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90]; if (typeof cur === 'number' && !L.includes(cur)) { L.push(cur); L.sort((a, b) => a - b); } for (const v of L) sel.append(h('option', { value: String(v) }, v + ' %'));
      if (cur === '*VARIES*') sel.append(h('option', { value: '*VARIES*' }, '*Khác nhau*')); sel.value = cur == null ? (byLayer ? 'BYLAYER' : '0') : String(cur);
    }
    /** Danh sách kiểu nét in theo tên: cur = tên | 'BYBLOCK' | undefined (đối tượng: theo layer; layer: Normal) | '*VARIES*' */
    pstOptions(sel, cur, byLayer = true) {
      sel.innerHTML = ''; sel.setAttribute('data-noi18n', 'true'); if (byLayer) sel.append(h('option', { value: '' }, 'ByLayer'), h('option', { value: 'BYBLOCK' }, 'ByBlock'));
      const L = this.app.pstNames(), at = cur && cur !== 'BYBLOCK' && cur !== '*VARIES*' ? L.find((n) => CAD.PStyle.same(n, cur)) : null; if (cur && cur !== 'BYBLOCK' && cur !== '*VARIES*' && !at) L.push(cur);
      for (const n of L) sel.append(h('option', { value: n }, n)); if (cur === '*VARIES*') sel.append(h('option', { value: '*VARIES*' }, CAD.t('*Khác nhau*'))); sel.value = cur ? at || cur : byLayer ? '' : 'Normal';
    }
    lwOptions(sel, cur, withByLayer = true) {
      sel.innerHTML = '';
      if (withByLayer) sel.append(h('option', { value: -1 }, 'ByLayer'));
      if (!withByLayer || +cur === -3) sel.append(h('option', { value: -3 }, 'Mặc định')); if (+cur === -2) sel.append(h('option', { value: -2 }, 'ByBlock'));
      for (const w of CAD.LINEWEIGHTS) sel.append(h('option', { value: w }, w.toFixed(2) + ' mm'));
      if (cur === '*VARIES*') sel.append(h('option', { value: '*VARIES*' }, '*Khác nhau*'));
      sel.value = String(cur);
    }
    layerOptions(sel, cur) {
      sel.innerHTML = '';
      for (const l of this.app.doc.layers) sel.append(h('option', { value: l.name, style: `color:${typeof l.color === 'number' ? CAD.ACI[l.color] : l.color}` }, `■ ${l.name}`));
      if (cur === '*VARIES*') sel.append(h('option', { value: '*VARIES*' }, '*Khác nhau*'));
      sel.value = cur;
    }
    common(field) {
      const ids = [...this.app.selection]; if (!ids.length) return null;
      let v; for (const id of ids) { const e = this.app.doc.get(id); if (!e) continue; if (v === undefined) v = e[field]; else if (v !== e[field]) return '*VARIES*'; }
      return v;
    }
    refreshRibbonProps() {
      const d = this.app.doc; const has = this.app.selection.size > 0;
      const ls = $('#rbLayer'); if (ls) this.layerOptions(ls, has ? this.common('layer') : d.curLayer);
      if ($('#rbColor')) {
        this.colorOptions($('#rbColor'), has ? this.common('color') : d.curColor);
        this.ltOptions($('#rbLt'), has ? this.common('lt') : d.curLt);
        this.lwOptions($('#rbLw'), has ? this.common('lw') : d.curLw);
      }
    }

    refreshAll() { this.refreshRibbonProps(); this.refreshLayers(); this.refreshProps(); }

    /* ---------- Tab Model / Layout ---------- */
    quickLayout() {
      const app = this.app; if (app.cmd) app.cancel(true);
      app.runCommand('LAYOUT'); for (const v of ['New', '', '', '', '']) app.submit(v);
      app.focusCanvas();
    }
    refreshSpaceTabs() {
      const root = $('#spaceTabs'); if (!root) return; const d = this.app.doc; root.innerHTML = '';
      const tab = (name, label, title) => {
        const b = h('button', { class: 'stab' + (d.space === name ? ' active' : ''), title }, name === 'MODEL' ? label : h('span', { 'data-noi18n': true }, label));
        b.addEventListener('click', () => { if (d.space !== name) this.app.setSpace(name); this.app.focusCanvas(); });
        if (name !== 'MODEL') {
          b.addEventListener('dblclick', () => { this.app.runCommand('LAYOUT'); this.app.submit('Rename'); this.app.submit(name); });
          b.addEventListener('contextmenu', (ev) => { ev.preventDefault(); if (d.space !== name) this.app.setSpace(name); const r = this.app.view.canvas.getBoundingClientRect(), run = (c) => () => this.app.runCommand(c), m = this.pickMenu(ev.clientX - r.left, ev.clientY - r.top, [['Thiết lập trang…', run('PAGESETUP')], ['Trang & khung tên…', run('TBSETUP')], ['Đổi tên layout', () => { this.app.runCommand('LAYOUT'); this.app.submit('Rename'); this.app.submit(name); }], ['In…', run('PLOT')]].map(([l, act]) => ({ label: CAD.t(l), act }))); m.style.top = Math.max(0, ev.clientY - m.offsetHeight - 6) + 'px'; });
        }
        root.append(b);
      };
      tab('MODEL', 'Model', 'Không gian mô hình (vẽ theo kích thước thật)');
      for (const L of d.layouts) tab(L.name, L.name, `${L.paper} ${L.orient === 'P' ? 'đứng' : 'ngang'} — nhấp đúp: đổi tên, nhấp phải: thiết lập trang, khung tên, in`);
      root.append(h('button', { class: 'stab add', title: 'Layout mới (A3 ngang, khung tên cơ khí, khung nhìn tự căn)', onclick: () => this.quickLayout() }, '+'));
    }

    /** Thiết lập trang: khổ giấy, hướng, khung tên + nội dung khung tên */
    /** Hộp thoại Plot (như AutoCAD): máy in, khổ giấy, hướng, vùng in, tỉ lệ, số bản, đen trắng */
    plotDialog() {
      const app = this.app, d = app.doc, L = d.curLayout(), LY = CAD.Layout; const cfg = app.plotCfg(); const nat = window.cadNative;
      const sel = (opts, v, on) => { const x = h('select'); opts.forEach(([k, l]) => x.append(h('option', { value: k }, l))); x.value = v; x.addEventListener('change', () => { on(x.value); info(); }); return x; };
      const fld = (l, el) => h('div', { class: 'field' }, h('label', {}, l), el);
      const papers = Object.entries(LY.PAPERS).map(([k, [w, hh]]) => [k, `${k} (${w}×${hh} mm)`]);
      // máy in: danh sách lấy từ Windows (bất đồng bộ)
      const pr = h('select'); pr.append(h('option', { value: '' }, 'Máy in mặc định của Windows'), h('option', { value: '#PDF' }, 'Lưu ra file PDF'));
      pr.value = cfg.printer || ''; pr.addEventListener('change', () => { cfg.printer = pr.value; info(); });
      if (nat && nat.printers) nat.printers().then((list) => {
        for (const p of list) pr.append(h('option', { value: p.name, 'data-noi18n': true }, p.label + (p.isDefault ? ' ✓' : '')));
        if (cfg.printer) { if (![...pr.options].some((o) => o.value === cfg.printer)) pr.append(h('option', { value: cfg.printer, 'data-noi18n': true }, `${cfg.printer} (${CAD.t('không có trên máy')})`)); pr.value = cfg.printer; }
        if (!list.length) pr.append(h('option', { value: '', disabled: true }, '(Windows không báo máy in nào)'));
      });
      const PS = CAD.PageSetup, vb = app.view.viewBox(), setups = PS.named(d, !L), own = (L || d.msPlot || {}).plot;
      const psel = h('select', { 'data-noi18n': true }); psel.append(h('option', { value: '' }, own && !cfg.n ? `<${CAD.t('Theo bản vẽ')}>` : `<${CAD.t('Không')}>`)); for (const q of setups) psel.append(h('option', { value: q.n }, q.n)); psel.append(h('option', { value: '#new' }, CAD.t('Thêm…')), h('option', { value: '#man' }, CAD.t('Quản lý…'))); psel.value = setups.some((q) => q.n === cfg.n) ? cfg.n : '';
      psel.addEventListener('change', () => {
        const v = psel.value; if (close) close(); if (v === '#man') { this.pageSetupManager(); return; }
        if (v === '#new') { const i = h('input', { type: 'text', maxlength: 250, value: `Setup${setups.length + 1}`, 'data-noi18n': true }); this.modal('Thêm thiết lập trang', h('div', {}, h('p', { class: 'muted' }, 'Lưu các thiết lập in hiện tại thành thiết lập trang có tên:'), i), [['Huỷ', () => { setTimeout(() => this.plotDialog(), 0); }], ['OK', () => { const n = i.value.trim(); if (!PS.okName(n) || PS.find(d, n, !L)) { app.print('Tên thiết lập trang không hợp lệ hoặc đã có.', 'err'); return false; } const S = PS.fromCfg(d, L, cfg, vb); S.n = n; app.commit('PAGESETUP', () => PS.save(d, S, vb)); cfg.n = n; setTimeout(() => this.plotDialog(), 0); }, true]], () => { setTimeout(() => this.plotDialog(), 0); }); return; }
        if (v) app.plotUse(cfg, Object.assign(PS.copy(PS.find(d, v, !L)), { n: v })); else { cfg.sp = null; app.plotCfg(); } this.plotDialog();
      });
      if (cfg.paper === 'setup' && cfg.pw > 0) papers.push(['setup', `${G.fmt(cfg.pw, 0)}×${G.fmt(cfg.ph, 0)} mm`]);
      const paper = sel(L ? [['layout', cfg.pw > 0 && cfg.n ? `Theo thiết lập (${G.fmt(cfg.pw, 0)}×${G.fmt(cfg.ph, 0)} mm)` : `Theo layout (${G.fmt(L.w, 0)}×${G.fmt(L.h, 0)} mm)`], ...papers] : papers, cfg.paper, (v) => { cfg.paper = v; });
      const orient = sel([['L', 'Ngang'], ['P', 'Đứng']], cfg.orient, (v) => { cfg.orient = v; });
      const areas = [...(L ? [['layout', 'Layout (cả tờ giấy)']] : []), ['display', 'Màn hình hiện tại'], ['extents', 'Toàn bộ bản vẽ'], ['window', cfg.win ? 'Cửa sổ (đã chọn)' : 'Cửa sổ (chọn trong bản vẽ)'], ...(cfg.area === 'limits' ? [['limits', 'Giới hạn (Limits)']] : []), ...CAD.Views.list(app.doc, L).map((v) => ['view:' + v.n, CAD.t('Khung nhìn đặt tên') + ': ' + v.n])];
      const area = sel(areas, cfg.area === 'view' ? 'view:' + ((CAD.Views.find(app.doc, cfg.view) || {}).n || '') : cfg.area, (v) => { if (v.startsWith('view:')) { cfg.view = v.slice(5); v = 'view'; } cfg.area = v; if (v === 'window' && !cfg.win) { pickWin(); return; } const f = v !== 'layout'; scF.style.visibility = f ? '' : 'hidden'; offB.style.display = f ? '' : 'none'; });
      const scs = [['fit', 'Vừa khổ giấy'], ...LY.SCALES.map((s) => [LY.scaleLabel(s), LY.scaleLabel(s)])];
      if (cfg.scale !== 'fit' && !scs.some(([k]) => k === cfg.scale)) scs.push([cfg.scale, cfg.scale]);
      const scale = sel(scs, cfg.scale, (v) => { cfg.scale = v; });
      const copies = h('input', { type: 'number', min: 1, max: 99, step: 1, value: cfg.copies || 1 }); copies.addEventListener('input', () => { cfg.copies = Math.max(1, Math.min(99, parseInt(copies.value, 10) || 1)); });
      const mono = h('input', { type: 'checkbox' }); mono.checked = !!cfg.mono; mono.addEventListener('change', () => { cfg.mono = mono.checked; });
      const trc = h('input', { type: 'checkbox' }); trc.checked = !cfg.noTr; trc.addEventListener('change', () => { cfg.noTr = !trc.checked; });
      // bảng kiểu nét in (.ctb)
      const st = h('select'), again = (n) => { if (n) cfg.ctb = n; this.plotDialog(); };
      const fillCtb = (names) => { st.innerHTML = ''; st.append(h('option', { value: '' }, 'Không dùng')); const L0 = names.slice(); if (cfg.ctb && !L0.some((n) => n.toUpperCase() === cfg.ctb.toUpperCase())) L0.push(cfg.ctb); for (const n of L0) st.append(h('option', { value: n, 'data-noi18n': true }, names.includes(n) || !names.length ? n : `${n} (${CAD.t('không có trên máy')})`)); st.append(h('option', { value: '#new' }, 'Tạo mới…')); st.value = L0.find((n) => n.toUpperCase() === (cfg.ctb || '').toUpperCase()) || ''; };
      fillCtb([]); CAD.PStyle.forget(); CAD.PStyle.list(app.doc).then((l) => fillCtb(l.map((x) => x.name)));
      const editCtb = async (nw) => { let T = null; try { T = await CAD.PStyle.load((!nw || cfg.ctb) && cfg.ctb || (app.doc.pst ? 'acad.stb' : 'acad.ctb')); } catch (e) { /* báo dưới */ } if (!T) { app.print(CAD.t(`Không đọc được bảng nét "${cfg.ctb}"`), 'err'); return; } if (nw) { T = CAD.PStyle.clone(T, T.named ? 'MyStyle.stb' : 'MyStyle.ctb'); T.fresh = true; } if (close) close(); this.ctbEditor(T, again); };
      st.addEventListener('change', () => { if (st.value === '#new') { st.value = cfg.ctb || ''; editCtb(true); } else cfg.ctb = st.value; });
      const edB = h('button', { class: 'btn', title: 'Sửa bảng kiểu nét in', onclick: () => { if (cfg.ctb) editCtb(false); else app.print('Hãy chọn một bảng nét trước.', 'err'); } }, 'Sửa…');
      const flag = (b, l, on) => { const c = h('input', { type: 'checkbox' }); c.checked = !!(cfg.pf & b); c.addEventListener('change', () => { cfg.pf = c.checked ? cfg.pf | b : cfg.pf & ~b; if (on) on(); }); return [c, h('label', { class: 'chk' }, c, l)]; };
      const [cLw, lLw] = flag(128, 'In bề dày nét của đối tượng'), [cSt, lSt] = flag(32, 'In theo bảng kiểu nét', () => syncF()), [, lSc] = flag(64, 'Co bề dày nét theo tỉ lệ in');
      const syncF = () => { cLw.disabled = cSt.checked; if (cSt.checked) { cLw.checked = true; cfg.pf |= 128; } }; syncF(); // in theo bảng nét thì luôn in bề dày, như AutoCAD
      const cen = h('input', { type: 'checkbox' }); cen.checked = cfg.center !== false; const flip = h('input', { type: 'checkbox' }); flip.checked = !!cfg.flip; flip.addEventListener('change', () => { cfg.flip = flip.checked; });
      const off = ['ox', 'oy'].map((k) => { const x = h('input', { type: 'number', step: 'any', value: cfg[k] || 0, style: 'width:70px' }); x.addEventListener('input', () => { const v = parseFloat(x.value); cfg[k] = isFinite(v) ? v : 0; }); return x; });
      const syncC = () => { cfg.center = cen.checked; off.forEach((x) => { x.disabled = cen.checked; }); }; cen.addEventListener('change', syncC); syncC(); const scF = fld('Tỉ lệ in (1 đơn vị = 1 mm)', scale), offB = h('div', {}, h('label', { class: 'chk' }, cen, 'Canh giữa trang'), h('div', { class: 'optRow' }, h('label', {}, 'Dời gốc in X, Y (mm)'), ...off)); if (cfg.area === 'layout') { scF.style.visibility = 'hidden'; offB.style.display = 'none'; }
      const preview = async () => { await app.plotReal(cfg); const T = cfg.ctb && cfg.pf & 32 ? await app.plotTable(cfg.ctb) : null, pg = app.plotPage(cfg, T); if (!pg) { app.print('Không có gì để in.', 'err'); return; } if (close) close(); this.plotPreview(pg, { cfg, back: (w) => { if (w === 'plot') app.plotRun(cfg); else this.plotDialog(); } }); };
      const winBtn = h('button', { class: 'btn' }, 'Chọn cửa sổ <');
      const note = h('p', { class: 'muted', style: 'font-size:11px;margin:6px 0 0' }), note2 = h('p', { class: 'muted', style: 'font-size:11px;margin:2px 0 0;min-height:15px' });
      let close = null, asked = '';
      // lề thật của máy in: hỏi khi đổi máy, khổ giấy
      const real = () => { const k = [cfg.printer || '', ...app.plotSize(cfg, L)].join('|'); if (k === asked) return; asked = k; delete cfg.rc; note2.textContent = ''; app.plotReal(cfg, L).then((C) => { if (k !== asked || !C) return; const [w, hh] = app.plotSize(cfg, L);
        note2.textContent = C.miss ? CAD.t('Máy in không có khổ giấy này: bản in có thể bị cắt hoặc ra khổ khác.') : CAD.t(`Lề máy in (trái, dưới, phải, trên): ${PS.realM(C, w > hh, false).map((v) => G.fmt(v, 1)).join(' / ')} mm; phần hình nằm trong lề không in ra.`); info(); }); };
      const pickWin = () => { if (close) close(); app._plotPrinter = cfg.printer; app.runCommand('PLOTWINDOW'); };
      winBtn.addEventListener('click', pickWin);
      const info = () => { real();
        if (L && cfg.area === 'layout') { note.textContent = cfg.paper === 'layout' ? CAD.t(`In đúng khổ layout ${G.fmt(L.w, 0)}×${G.fmt(L.h, 0)} mm, tỉ lệ 1:1.`) : CAD.t('Layout được thu/phóng cho vừa khổ giấy đã chọn.'); return; }
        const box = cfg.area === 'window' && cfg.win ? cfg.win : cfg.area === 'view' ? PS.area(d, L, { t: 3, vw: cfg.view }) : cfg.area === 'limits' && cfg.lim ? cfg.lim : cfg.area !== 'display' ? PS.area(d, L, { t: 1 }) : app.view.frameBox();
        const [pw, ph] = app.plotSize(cfg, L);
        if (!G.bboxValid(box)) { note.textContent = CAD.t('Không có gì để in.'); return; }
        const bw = box.maxx - box.minx, bh = box.maxy - box.miny; const M = cfg.rc && cfg.rc.m ? PS.realM(cfg.rc, pw > ph, cfg.flip) : cfg.m || [5, 5, 5, 5], fit = Math.min((pw - M[0] - M[2]) / bw, (ph - M[1] - M[3]) / bh);
        const s = cfg.scale === 'fit' ? fit : LY.parseScale(cfg.scale) || fit;
        note.textContent = CAD.t(`Khổ ${G.fmt(pw, 0)}×${G.fmt(ph, 0)} mm; hình in ${G.fmt(bw * s, 0)}×${G.fmt(bh * s, 0)} mm, tỉ lệ ${LY.scaleLabel(s)}${bw * s > pw + 0.5 || bh * s > ph + 0.5 ? ' — lớn hơn khổ giấy, phần thừa bị cắt' : ''}.`);
      };
      const body = h('div', { class: 'plotDlg', style: 'min-width:560px' },
        h('div', { class: 'field', style: 'margin-bottom:8px' }, h('label', {}, 'Thiết lập trang'), psel),
        h('div', { class: 'grid2' },
          fld('Máy in', pr), fld('Số bản', copies),
          fld('Khổ giấy', paper), fld('Hướng giấy', orient),
          fld('Vùng in', area), fld('', winBtn),
          scF, fld('Bảng kiểu nét in (CTB)', h('span', { style: 'display:flex;gap:5px' }, st, edB))),
        h('div', { class: 'grid2', style: 'margin-top:6px' }, h('div', {}, lSt, lLw, L ? lSc : null, h('label', { class: 'chk' }, mono, 'In đen trắng'), h('label', { class: 'chk' }, trc, 'In độ trong suốt')),
          h('div', {}, offB, h('label', { class: 'chk' }, flip, 'In lộn ngược'))),
        note, note2);
      info();
      close = this.modal(L ? `In — ${L.name}` : 'In — Model', body, [
        ['Huỷ'],
        ['Xem trước…', () => { preview(); return false; }],
        [L ? 'Lưu vào layout' : 'Lưu vào bản vẽ', () => { app.print(app.plotApply(cfg) ? 'Đã lưu thiết lập in vào bản vẽ.' : 'Thiết lập in không đổi.', 'ok'); this.refreshSpaceTabs(); return false; }],
        ['Hộp thoại Windows…', () => { app._plotPrinter = cfg.printer; app.plotRun(Object.assign({}, cfg, { dialog: true, printer: cfg.printer === '#PDF' ? '' : cfg.printer })); }],
        ['In', () => { app._plotPrinter = cfg.printer; app.plotRun(cfg); }, true]]);
    }
    pageSetupDialog() {
      const app = this.app, d = app.doc, L = d.curLayout(), LY = CAD.Layout; if (!L) { app.print('Hãy mở một layout trước.', 'err'); return; }
      const tb0 = L.ents.find((e) => e.type === 'tblock'); const ut0 = LY.userTB.find(L);
      const st = { name: L.name, paper: L.paper, orient: L.orient, style: tb0 ? tb0.style : ut0 ? 'U:' + ut0.name : '', ml: tb0 ? tb0.ml : 25, mo: tb0 ? tb0.mo : 10, f: Object.assign({}, tb0 ? tb0.f : { date: new Date().toLocaleDateString('vi-VN') }) };
      const sel = (opts, v, on) => { const x = h('select'); opts.forEach(([k, l]) => x.append(h('option', { value: k }, l))); x.value = v; x.addEventListener('change', () => on(x.value)); return x; };
      const inp = (v, on, type = 'text') => { const x = h('input', { type, value: v ?? '', step: 'any' }); x.addEventListener('input', () => on(type === 'number' ? parseFloat(x.value) : x.value)); return x; };
      const fld = (l, el) => h('div', { class: 'field' }, h('label', {}, l), el);
      const fieldsBox = h('div', { class: 'grid2' });
      const drawFields = () => {
        fieldsBox.innerHTML = ''; if (!LY.STYLES[st.style]) return; // không có / mẫu riêng: không có trường nhập
        const keys = [...new Set(LY.STYLES[st.style].cells.map((c) => c.k).filter(Boolean))];
        for (const k of keys) fieldsBox.append(fld(LY.FIELDS[k] || k, inp(st.f[k], (v) => { st.f[k] = v; })));
      };
      const body = h('div', { style: 'min-width:600px' },
        h('div', { class: 'grid2' },
          fld('Tên layout', inp(st.name, (v) => { st.name = v.trim(); })),
          fld('Khổ giấy', sel(Object.entries(LY.PAPERS).map(([k, [w, hh]]) => [k, `${k} (${w}×${hh} mm)`]), st.paper, (v) => { st.paper = v; })),
          fld('Hướng giấy', sel([['L', 'Ngang'], ['P', 'Đứng']], st.orient, (v) => { st.orient = v; })),
          fld('Khung tên', sel([['', 'Không có'], ...Object.entries(LY.STYLES).map(([k, v]) => [k, v.n]), ...LY.userTB.list().map((n) => ['U:' + n, `★ ${n} (${CAD.t('mẫu riêng')})`])], st.style, (v) => { st.style = v; if (LY.STYLES[v]) { st.ml = LY.STYLES[v].ml; st.mo = LY.STYLES[v].mo; } drawFields(); })),
          fld('Lề trái (đóng tập)', inp(st.ml, (v) => { st.ml = v; }, 'number')), fld('Lề khác', inp(st.mo, (v) => { st.mo = v; }, 'number'))),
        h('div', { class: 'cat' }, 'Nội dung khung tên (Tỉ lệ, Tờ để trống = tự tính)'), fieldsBox);
      drawFields();
      this.modal(`Thiết lập trang — ${L.name}`, body, [
        ['Xoá layout', () => { if (!confirm(CAD.t(`Xoá layout "${L.name}"?`))) return false; app.commit('LAYOUT', () => { d.layouts.splice(d.layouts.indexOf(L), 1); }); app.setSpace('MODEL'); return true; }],
        ['Huỷ'],
        ['Áp dụng', () => {
          if (!st.name || (st.name !== L.name && (st.name.toUpperCase() === 'MODEL' || d.layoutByName(st.name)))) { app.print('Tên layout không hợp lệ hoặc đã có.', 'err'); return false; }
          app.commit('PAGESETUP', () => {
            if (st.name !== L.name) { L.name = st.name; d.space = st.name; }
            const snap = LY.snapLayout(L); LY.setPaper(L, st.paper, st.orient);
            const tb = L.ents.find((e) => e.type === 'tblock');
            if (/^U:/.test(st.style)) { LY.userTB.place(d, L, st.style.slice(2)); d.rebuildIndex(); return; } // mẫu riêng: co vừa khổ mới
            const ut = LY.userTB.find(L); if (ut) L.ents.splice(L.ents.indexOf(ut.e), 1); // bỏ mẫu riêng khi chọn kiểu khác
            if (!st.style) { if (tb) L.ents.splice(L.ents.indexOf(tb), 1); }
            if (!(st.ml >= 0)) st.ml = (LY.STYLES[st.style] || LY.STYLES.CK).ml; if (!(st.mo >= 0)) st.mo = (LY.STYLES[st.style] || LY.STYLES.CK).mo; // ô lề để trống → mặc định
            if (!st.style) { /* bỏ khung tên */ } else if (tb) Object.assign(tb, { style: st.style, ml: st.ml, mo: st.mo, f: st.f });
            else d.add({ type: 'tblock', p: { x: 0, y: 0 }, w: L.w, h: L.h, style: st.style, ml: st.ml, mo: st.mo, f: st.f, layer: '0' }, true);
            LY.fitToSheet(L, snap); // khung nhìn đi theo khổ / lề / kiểu khung tên mới
            d.rebuildIndex();
          });
          app.view.zoomExtents(); this.refreshSpaceTabs(); return true;
        }, true]]);
    }

    /* ---------- Danh sách layer nhanh ---------- */
    refreshLayers() {
      const d = this.app.doc; const root = $('#layersList'); root.innerHTML = '';
      for (const l of d.layers) {
        const col = typeof l.color === 'number' ? CAD.ACI[l.color] : l.color;
        const row = h('div', { class: 'lrow' + (l.name === d.curLayer ? ' cur' : ''), title: 'Nhấp đúp để đặt làm layer hiện hành' });
        const bOn = h('button', { class: 'icon-btn' + (l.on ? '' : ' off'), title: 'Bật/Tắt' }, '💡');
        const bFr = h('button', { class: 'icon-btn' + (l.frozen ? '' : ' off'), title: 'Đóng băng' }, '❄');
        const bLk = h('button', { class: 'icon-btn' + (l.locked ? '' : ' off'), title: 'Khoá' }, '🔒');
        const tg = (f) => (ev) => { ev.stopPropagation(); if (f === 'frozen' && l.name === d.curLayer && !l.frozen) { this.app.print('Không thể đóng băng layer hiện hành.', 'err'); return; } this.app.commit('LAYER', () => { l[f] = !l[f]; }); };
        bOn.addEventListener('click', tg('on')); bFr.addEventListener('click', tg('frozen')); bLk.addEventListener('click', tg('locked'));
        row.append(h('span', { class: 'swatch', style: `background:${col}` }), h('span', { class: 'nm', 'data-noi18n': true }, l.name), bOn, bFr, bLk);
        row.addEventListener('dblclick', () => { d.curLayer = l.name; this.refreshAll(); });
        root.append(row);
      }
    }

    /* ---------- Bảng thuộc tính ---------- */
    toggleProps(show) { $('#side').classList.toggle('hidden', !show); this.app.view.resize(); }
    /** Nhiều mặt cắt đang chọn (kể cả lẫn với đối tượng khác): đổi mẫu, tỉ lệ, góc, gốc, kiểu đảo cùng lúc; ô để *Khác nhau* khi giá trị không giống nhau */
    /** Ô chọn màu nền của mẫu tô. cur: số ACI | '#rrggbb' | null | '*VARIES*' */
    bgSelect(cur, fn) {
      const s = h('select'), v = cur == null ? '' : String(cur); s.append(h('option', { value: '' }, 'Không')); if (cur === '*VARIES*') s.append(h('option', { value: v }, '*Khác nhau*'));
      for (let i = 1; i <= 9; i++) s.append(h('option', { value: i, style: `color:${CAD.ACI[i]}` }, `■ ${i} ${CAD.aciName[i]}`));
      if (typeof cur === 'number' && cur > 9) s.append(h('option', { value: v, style: `color:${CAD.ACI[cur]}` }, `■ Màu ${cur}`)); if (v[0] === '#') s.append(h('option', { value: v, style: `color:${v}` }, `■ ${v}`));
      s.append(h('option', { value: 'MORE' }, 'Chọn màu khác…'), h('option', { value: 'RGB' }, 'Màu RGB…')); s.value = v;
      const rgb = h('input', { type: 'color', value: v[0] === '#' ? v : '#ffffff', style: 'position:absolute;width:0;height:0;opacity:0;pointer-events:none', tabindex: -1 }); rgb.addEventListener('change', () => fn(rgb.value.toLowerCase()));
      s.addEventListener('change', () => { const x = s.value; if (x === '*VARIES*') return; if (x === 'MORE') { s.value = v; this.aciPicker(fn); } else if (x === 'RGB') { s.value = v; rgb.click(); } else fn(x === '' ? null : x[0] === '#' ? x : +x); });
      return h('span', { style: 'display:contents' }, s, rgb);
    }
    hatchProps(L, body, row) {
      if (L.length < 2) return; const app = this.app, d = app.doc, HT = CAD.Hatch, V = '*VARIES*', set = (o) => app.commit('PROPS', () => HT.setMany(L, o, d));
      const com = (f) => { const v = f(L[0]); return L.every((e) => { const w = f(e); return w === v || (typeof v === 'number' && Math.abs(w - v) <= 1e-9 * (1 + Math.abs(v))); }) ? v : V; };
      const pick = (lbl, cur, opts, fn) => { const s = h('select'); if (cur === V || !opts.some(([v]) => v === cur)) s.append(h('option', { value: String(cur) }, cur === V ? '*Khác nhau*' : String(cur))); for (const [v, t] of opts) s.append(h('option', { value: v }, t)); s.value = String(cur); s.addEventListener('change', () => { if (s.value !== V) fn(s.value); }); row(lbl, s); };
      const num = (lbl, cur, fn) => { const i = h('input', { type: 'number', step: 'any', value: cur === V ? '' : G.fmt(cur, app.prec), placeholder: cur === V ? CAD.t('*Khác nhau*') : '' }); i.addEventListener('change', () => { const v = parseFloat(i.value); if (isFinite(v)) fn(v); }); row(lbl, i); };
      body.append(h('div', { class: 'cat' }, `Mặt cắt × ${L.length}`));
      pick('Mẫu', com((e) => (e.grad ? 'GRADIENT ' + (e.grad.name || 'LINEAR') : HT.isUser(e.pat) ? HT.USER : String(e.pat || '').toUpperCase())), [[HT.USER, 'User defined (đặt bước nét)'], ...Object.entries(HT.PATTERNS).map(([k, v]) => [k, `${k} — ${v.d}${v.user ? ' (.pat)' : ''}`])], (v) => { if (HT.PATTERNS[v] || HT.isUser(v)) set({ pat: v }); });
      const usr = L.every((e) => HT.isUser(e.pat)); if (usr) pick('Hai chiều', com((e) => (HT.isDbl(e) ? '1' : '0')), [['0', 'Không'], ['1', 'Có']], (v) => set({ dbl: v === '1' }));
      if (!L.every(HT.isSolid)) row('Màu nền', this.bgSelect(com((e) => (e.bgc == null ? null : e.bgc)), (c) => set({ bgc: c })));
      num(usr ? 'Bước nét' : 'Tỉ lệ mẫu', com((e) => e.scale || 1), (v) => { if (v > 0) set({ scale: v }); }); num('Góc mẫu', com((e) => +G.deg(G.normAng(e.ang || 0)).toFixed(9)), (v) => set({ ang: G.rad(v) }));
      num('Gốc mẫu X', com((e) => (e.org || { x: 0 }).x), (v) => set({ org: { x: v } })); num('Gốc mẫu Y', com((e) => (e.org || { y: 0 }).y), (v) => set({ org: { y: v } }));
      { const s = h('select', { title: 'Mỗi mặt cắt lấy góc khung bao của chính nó làm gốc mẫu' }); for (const [v, t] of [['', '—'], ['BL', 'Dưới trái'], ['BR', 'Dưới phải'], ['TR', 'Trên phải'], ['TL', 'Trên trái'], ['C', 'Tâm']]) s.append(h('option', { value: v }, t)); s.addEventListener('change', () => { if (s.value) set({ org: { c: s.value } }); }); row('Gốc theo khung biên', s); }
      pick('Kiểu đảo', com((e) => String(e.isl || 0)), [['0', 'Normal (tô xen kẽ)'], ['1', 'Outer (chỉ vùng ngoài)'], ['2', 'Ignore (tô cả đảo)']], (v) => set({ isl: +v }));
      { const c = com((e) => (e.assoc ? '1' : '0')); pick('Liên kết', c, c === '0' ? [['0', 'Không']] : c === '1' ? [['1', 'Có'], ['0', 'Không']] : [['0', 'Không']], (v) => { if (v === '0') set({ assoc: false }); }); }
      if (L.length <= 2000) row('Tổng diện tích', h('input', { value: G.fmt(L.reduce((s, e) => s + E.area(e), 0), app.prec), readonly: true }));
      { const b = h('button', { class: 'btn', title: 'HATCHEDIT với các mặt cắt đang chọn' }, 'Sửa các mặt cắt…'); b.addEventListener('click', () => app.runCommand('HATCHEDIT')); row('', b); }
    }
    refreshProps() {
      const app = this.app, d = app.doc; const body = $('#propsBody'); body.innerHTML = '';
      const ids = [...app.selection].filter((id) => d.get(id));
      $('#selInfo').textContent = ids.length ? `Đã chọn: ${ids.length}` : `${d.entities.length} đối tượng`;
      if (!ids.length) {
        body.append(h('div', { class: 'cat' }, 'Không chọn gì'));
        const f = (lbl, v) => body.append(h('div', { class: 'field' }, h('label', {}, lbl), h('input', { value: v, readonly: true })));
        f('Layer hiện hành', d.curLayer); f('Số đối tượng', d.entities.length); f('Số layer', d.layers.length); f('Tỉ lệ đường', d.ltscale);
        f('Cao chữ', d.textH); f('Tỉ lệ dim', d.dimStyle.dimscale);
        const ext = app.loading ? null : d.extents(); /* đang mở file: chưa có chỉ mục, tính phạm vi rất tốn (afterLoad làm lại) */ if (ext && G.bboxValid(ext)) { f('Phạm vi X', `${G.fmt(ext.minx, 2)} … ${G.fmt(ext.maxx, 2)}`); f('Phạm vi Y', `${G.fmt(ext.miny, 2)} … ${G.fmt(ext.maxy, 2)}`); }
        return;
      }
      const types = new Set(ids.map((id) => d.get(id).type));
      body.append(h('div', { class: 'cat' }, types.size === 1 ? `${ids.length === 1 ? E.typeName(d.get(ids[0])) : E.TYPE_NAMES[[...types][0]]}${ids.length > 1 ? ' × ' + ids.length : ''}` : `Nhiều loại (${ids.length})`));
      const setAll = (fn, label = 'PROPS') => app.commit(label, () => { for (const id of ids) { const e = d.get(id); if (e && d.isEditable(e)) fn(e); } });
      // Chung
      const sL = h('select'); this.layerOptions(sL, this.common('layer')); sL.addEventListener('change', () => setAll((e) => { e.layer = sL.value; }));
      const sC = h('select'); this.colorOptions(sC, this.common('color')); sC.addEventListener('change', () => { if (sC.value === 'MORE') { this.aciPicker((c) => setAll((e) => { e.color = c; })); return; } setAll((e) => { e.color = sC.value === 'BYLAYER' ? 'BYLAYER' : +sC.value; }); });
      const sT = h('select'); this.ltOptions(sT, this.common('lt')); sT.addEventListener('change', () => setAll((e) => { e.lt = sT.value; }));
      const sW = h('select'); this.lwOptions(sW, this.common('lw')); sW.addEventListener('change', () => setAll((e) => { e.lw = +sW.value; }));
      const row = (lbl, el) => body.append(h('div', { class: 'field' }, h('label', {}, lbl), el));
      const sR = h('select'); this.trOptions(sR, this.common('tr')); sR.addEventListener('change', () => { if (sR.value !== '*VARIES*') setAll((e) => CAD.Commands.setTr(e, sR.value)); });
      row('Layer', sL); row('Màu', sC); row('Kiểu đường', sT); row('Bề dày', sW); row('Trong suốt', sR);
      if (d.pst) { const sP = h('select'), fillP = () => this.pstOptions(sP, this.common('pst')); fillP(); app.pstReady(fillP); sP.addEventListener('change', () => { if (sP.value !== '*VARIES*') setAll((e) => CAD.Commands.setPst(e, sP.value)); }); row('Kiểu nét in', sP); }
      const ltsI = h('input', { type: 'number', step: 'any', value: this.common('lts') === '*VARIES*' ? '' : (this.common('lts') || 1) });
      ltsI.addEventListener('change', () => { const v = parseFloat(ltsI.value); if (v > 0) setAll((e) => { e.lts = v; }); }); row('Tỉ lệ đường', ltsI);
      if (ids.length !== 1) { this.hatchProps(ids.map((id) => d.get(id)).filter((e) => e.type === 'hatch' && d.isEditable(e)), body, row); return; }
      // Hình học
      const e = d.get(ids[0]); const p = app.prec;
      body.append(h('div', { class: 'cat' }, CAD.UCS.cur(d).w ? 'Hình học' : 'Hình học (theo UCS)'));
      const num = (lbl, get, set, ro) => {
        const inp = h('input', { type: ro ? 'text' : 'number', step: 'any', value: G.fmt(get(), p), readonly: !!ro });
        if (!ro) inp.addEventListener('change', () => { const v = parseFloat(inp.value); if (isFinite(v)) app.commit('PROPS', () => set(v)); });
        row(lbl, inp);
      };
      const txt = (lbl, get, set) => { const inp = h('input', { type: 'text', value: get() }); inp.addEventListener('change', () => app.commit('PROPS', () => set(inp.value))); row(lbl, inp); };
      const deg = (r) => G.deg(G.normAng(r));
      // toạ độ, góc theo UCS đang dùng (như bảng Properties của AutoCAD); không đặt UCS thì là hệ của bản vẽ
      const UC = CAD.UCS, uc = UC.cur(d), degU = (r) => (uc.w ? deg(r) : +deg(r - uc.a).toFixed(9) % 360), radU = (v) => G.rad(v) + uc.a;
      const putXY = (q, k, v) => { const w = UC.toW(uc, Object.assign({}, UC.toL(uc, q), { [k]: v })); if (uc.w) q[k] = v; else { q.x = w.x; q.y = w.y; } };
      const xy = (lx, ly, get) => { num(lx, () => UC.toL(uc, get()).x, (v) => putXY(get(), 'x', v)); num(ly, () => UC.toL(uc, get()).y, (v) => putXY(get(), 'y', v)); };
      const back = (lbl, on, set) => { const s = h('select', { title: 'Chữ hiện ngược như nhìn qua gương. MIRROR tạo chữ như vậy khi MIRRTEXT = 1' }, h('option', { value: '0' }, 'Không'), h('option', { value: '1' }, 'Có')); s.value = on ? '1' : '0'; s.addEventListener('change', () => app.commit('PROPS', () => set(s.value === '1'))); row(lbl, s); };
      switch (e.type) {
        case 'line':
          if (e.inf) { const X = CAD.Xline, org = () => UC.toL(uc, e.o); num('Gốc X', () => org().x, (v) => X.set(e, UC.toW(uc, { x: v, y: org().y }), X.dir(e))); num('Gốc Y', () => org().y, (v) => X.set(e, UC.toW(uc, { x: org().x, y: v }), X.dir(e))); num('Góc', () => G.deg(G.normAng(G.ang(e.p1, e.p2) - uc.a)), (v) => X.set(e, e.o, G.polar({ x: 0, y: 0 }, G.rad(v) + uc.a, 1))); break; }
          xy('Đầu X', 'Đầu Y', () => e.p1);
          xy('Cuối X', 'Cuối Y', () => e.p2);
          num('Chiều dài', () => G.dist(e.p1, e.p2), (v) => { e.p2 = G.polar(e.p1, G.ang(e.p1, e.p2), v); });
          num('Góc (°)', () => degU(G.ang(e.p1, e.p2)), (v) => { e.p2 = G.polar(e.p1, radU(v), G.dist(e.p1, e.p2)); });
          num('ΔX', () => UC.vl(uc, G.sub(e.p2, e.p1)).x, null, true); num('ΔY', () => UC.vl(uc, G.sub(e.p2, e.p1)).y, null, true);
          break;
        case 'circle':
          xy('Tâm X', 'Tâm Y', () => e.c);
          num('Bán kính', () => e.r, (v) => { if (v > 0) e.r = v; }); num('Đường kính', () => e.r * 2, (v) => { if (v > 0) e.r = v / 2; });
          num('Chu vi', () => G.TAU * e.r, (v) => { if (v > 0) e.r = v / G.TAU; }); num('Diện tích', () => Math.PI * e.r * e.r, (v) => { if (v > 0) e.r = Math.sqrt(v / Math.PI); });
          break;
        case 'arc':
          xy('Tâm X', 'Tâm Y', () => e.c);
          num('Bán kính', () => e.r, (v) => { if (v > 0) e.r = v; });
          num('Góc đầu (°)', () => degU(e.a1), (v) => { e.a1 = G.normAng(radU(v)); }); num('Góc cuối (°)', () => degU(e.a2), (v) => { e.a2 = G.normAng(radU(v)); });
          num('Góc ở tâm', () => G.deg(G.sweep(e.a1, e.a2)), null, true); num('Dài cung', () => E.length(e), null, true);
          break;
        case 'ellipse': {
          const CV = CAD.Curves; const A = () => CV.eAxes(e);
          xy('Tâm X', 'Tâm Y', () => e.c);
          num('Bán trục lớn', () => A().a, (v) => { if (v > 0) { const b = A().b; e.maj = G.mul(A().u, v); e.ratio = b / v; if (e.ratio > 1) E.transform(e, [1, 0, 0, 1, 0, 0]); } });
          num('Bán trục nhỏ', () => A().b, (v) => { if (v > 0) { e.ratio = v / A().a; if (e.ratio > 1) E.transform(e, [1, 0, 0, 1, 0, 0]); } });
          num('Góc trục lớn', () => degU(Math.atan2(e.maj.y, e.maj.x)), (v) => { const a = A().a; e.maj = G.polar({ x: 0, y: 0 }, radU(v), a); });
          if (!CV.eFull(e)) {
            num('Tham số đầu', () => deg(e.t1), (v) => { e.t1 = G.normAng(G.rad(v)); });
            num('Tham số cuối', () => deg(e.t2), (v) => { e.t2 = G.normAng(G.rad(v)); });
          } else num('Diện tích', () => E.area(e), null, true);
          num('Chiều dài', () => E.length(e), null, true);
          break;
        }
        case 'spline': {
          const CV = CAD.Curves;
          num('Bậc', () => e.deg, null, true); num('Số đỉnh điều khiển', () => (e.periodic ? e.ctrl.length - e.deg : e.ctrl.length), null, true);
          num('Số điểm đi qua', () => (e.fit ? e.fit.length : 0), null, true);
          row('Kín', h('input', { type: 'text', value: CV.sClosedGeom(e) ? 'Có' : 'Không', readonly: true }));
          if (e.fit && e.fit.length >= 2) {
            const bt = h('button', { class: 'btn' }, 'Bỏ điểm đi qua (sửa theo đỉnh điều khiển)'); bt.addEventListener('click', () => app.commit('PROPS', () => { delete e.fit; })); row('', bt);
          }
          num('Chiều dài', () => E.length(e), null, true);
          if (CV.sClosedGeom(e)) num('Diện tích', () => E.area(e), null, true);
          break;
        }
        case 'pline': {
          const cl = h('select'); cl.append(h('option', { value: '1' }, 'Có'), h('option', { value: '0' }, 'Không')); cl.value = e.closed ? '1' : '0';
          cl.addEventListener('change', () => app.commit('PROPS', () => { e.closed = cl.value === '1'; })); row('Kín', cl);
          num('Số đỉnh', () => e.pts.length, null, true); num('Chiều dài', () => E.length(e), null, true);
          if (e.closed) num('Diện tích', () => E.area(e), null, true);
          { const gw = h('input', { type: 'number', step: 'any', min: 0 }), g = E.PW.global(e); gw.value = g == null ? '' : G.fmt(g, p); if (g == null) gw.placeholder = CAD.t('Thay đổi');
            gw.addEventListener('change', () => { const v = parseFloat(gw.value); if (v >= 0) app.commit('PROPS', () => { e.pts.forEach((q) => E.PW.set(q, v, v)); }); }); row('Bề rộng chung', gw); }
          const vi = h('select'); e.pts.forEach((_, i) => vi.append(h('option', { value: i }, `Đỉnh ${i + 1}`)));
          row('Đỉnh', vi);
          const vx = h('input', { type: 'number', step: 'any' }), vy = h('input', { type: 'number', step: 'any' });
          const va = h('input', { type: 'number', step: 'any', min: 0 }), vb = h('input', { type: 'number', step: 'any', min: 0 });
          const showV = () => { const q = e.pts[+vi.value], w = E.PW.of(q); const l = UC.toL(uc, q); vx.value = G.fmt(l.x, p); vy.value = G.fmt(l.y, p); va.value = G.fmt(w[0], p); vb.value = G.fmt(w[1], p); };
          vi.addEventListener('change', showV); showV();
          for (const [inp, k] of [[vx, 'x'], [vy, 'y']]) inp.addEventListener('change', () => { const v = parseFloat(inp.value); if (isFinite(v)) app.commit('PROPS', () => putXY(e.pts[+vi.value], k, v)); });
          for (const [inp, i] of [[va, 0], [vb, 1]]) inp.addEventListener('change', () => { const v = parseFloat(inp.value); if (v >= 0) app.commit('PROPS', () => { const q = e.pts[+vi.value], w = E.PW.of(q); w[i] = v; E.PW.set(q, w[0], w[1]); }); });
          row('Đỉnh X', vx); row('Đỉnh Y', vy); row('Bề rộng đầu cạnh', va); row('Bề rộng cuối cạnh', vb);
          break;
        }
        case 'text': {
          const ta = h('textarea', { style: 'width:100%;height:48px;background:var(--field);color:inherit;border:1px solid var(--line);font:inherit' }); ta.value = e.text;
          ta.addEventListener('change', () => app.commit('PROPS', () => { e.text = ta.value; })); row('Nội dung', ta); if (CAD.MEdit) row('', h('button', { class: 'btn', onclick: () => this.mtextDialog({ e }) }, 'Soạn chữ…'));
          { const TL = CAD.Syms.textList(d); const ss = h('select'); for (const t of TL) ss.append(h('option', { value: t.n }, t.n)); const cu = TL.find((t) => t.n.toUpperCase() === String(e.style || 'Standard').toUpperCase());
            if (!cu && e.style) ss.append(h('option', { value: e.style }, e.style)); ss.value = cu ? cu.n : (e.style || TL[0].n);
            ss.addEventListener('change', () => app.commit('PROPS', () => { CAD.Syms.setStyle(d, e, ss.value); }));
            row('Kiểu chữ', ss); }
          num('Chiều cao', () => e.h, (v) => { if (v > 0) e.h = v; }); num('Góc xoay', () => degU(e.rot || 0), (v) => { e.rot = radU(v); });
          num('Hệ số rộng', () => e.wf || 1, (v) => { if (v > 0) e.wf = v; });
          num('Góc nghiêng', () => CAD.SHX ? CAD.SHX.obliqueOf(e, d) : (e.ob || 0), (v) => { if (Math.abs(v) <= 85) { if (v) e.ob = v; else e.ob = 0; } });
          back('Chữ soi gương', E.backward(e), (v) => E.setBack(e, v, !!e.mt || E.textLines(e).length > 1));
          xy('Vị trí X', 'Vị trí Y', () => e.p);
          const ja = h('select'); ['Trái', 'Giữa', 'Phải'].forEach((n, i) => ja.append(h('option', { value: i }, n))); ja.value = String(e.ha === 4 ? 1 : (e.ha || 0));
          ja.addEventListener('change', () => app.commit('PROPS', () => { e.ha = +ja.value; })); row('Căn ngang', ja);
          break;
        }
        case 'point': xy('X', 'Y', () => e.p); break;
        case 'insert': {
          const blk = d.blocks[String(e.name).toUpperCase()];
          if (e.tb && CAD.TblEdit.is(e, d)) { const TE = CAD.TblEdit, ks = h('select', { 'data-noi18n': true }, ...TE.styles(d).map((n) => h('option', { value: n }, n))); ks.value = TE.styles(d).find((n) => 'T:' + n.toUpperCase() === String(e.tb.s).toUpperCase()) || ''; ks.addEventListener('change', () => { app.commit('PROPS', () => TE.restyle(d, e, ks.value)); this.refreshAll(); }); row('Kiểu bảng', ks); }
          row('Tên khối', h('input', { value: e.name, readonly: true }));
          { // khung tên mẫu riêng (TBSAVE) đặt trong layout: đổi sang kiểu khác ngay tại đây
            const LY = CAD.Layout, Lo = d.space !== 'MODEL' && d.curLayout && d.curLayout(), ut = Lo && LY.userTB.find(Lo);
            if (ut && ut.e === e) {
              const ss = h('select'); LY.tbStyleOptions().forEach(([k, n]) => ss.append(h('option', { value: k }, n))); ss.value = 'U:' + ut.name;
              ss.addEventListener('change', () => { let ne = null; app.commit('TITLEBLOCK', () => { ne = LY.setTBStyle(d, Lo, ss.value); }); if (ne) { app.selection.clear(); app.selection.add(ne.id); } this.refreshAll(); });
              row('Khung tên', ss);
            }
            if (Lo && blk && (!ut || ut.e === e) && LY.TBT.find(d, Lo) === e) row('', h('button', { class: 'btn', onclick: () => { const why = LY.TBT.deny(d, e); if (why) app.print(why, 'err'); else this.tbDialog(e); } }, 'Sửa nội dung các ô…'));
          }
          num('Số đối tượng', () => (blk ? blk.ents.length : 0), null, true);
          xy('Vị trí X', 'Vị trí Y', () => e.p);
          num('Tỉ lệ X', () => e.sx == null ? 1 : e.sx, (v) => { if (v) e.sx = v; }); num('Tỉ lệ Y', () => e.sy == null ? 1 : e.sy, (v) => { if (v) e.sy = v; });
          num('Góc xoay', () => degU(e.rot || 0), (v) => { e.rot = radU(v); });
          if (e.clip) { const sc = h('select', {}, h('option', { value: '1' }, 'Bật'), h('option', { value: '0' }, 'Tắt')); sc.value = e.clip.off ? '0' : '1'; sc.addEventListener('change', () => app.commit('XCLIP', () => { const c = Object.assign({}, e.clip); if (sc.value === '0') c.off = true; else delete c.off; e.clip = c; })); row('Vùng cắt (XCLIP)', sc); }
          const B = CAD.Blocks;
          if (blk && blk.dynOf) row('Khối động', h('input', { value: blk.dynOf, readonly: true, 'data-noi18n': true }));
          const defs = B.attDefs(blk).filter((a) => !a.constant);
          if (defs.length) {
            body.append(h('div', { class: 'cat' }, 'Thuộc tính khối'));
            for (const a of defs) { const ml = B.isML(a, B.attValue(e, a)); txt(a.tag, () => (ml ? B.mlOut(B.attValue(e, a)) : B.attValue(e, a)), (v) => { e.atts = Object.assign(B.defaultAtts(blk), e.atts || {}, { [B.tagKey(a.tag)]: ml ? B.mlIn(v) : v }); }); } // nhiều dòng: \\P = xuống dòng
            const AT = B.attribs(e, d); if (AT.length) back('Chữ soi gương', AT.every(({ t }) => E.backward(t)), (v) => B.attBack(e, v, d));
          }
          /** Tham số theo đồ thị AutoCAD của khối bk: tên do khối đặt (không dịch); ev: tham chiếu trỏ thẳng vào định nghĩa (để đọc giá trị) */
          const agProps = (bk, ev) => {
            const val = (id) => B.agRun(bk, ev, d, []).vals[id];
            const setGv = (id, v) => { B.linkRef(e, d); B.keepPlace(e, d, () => { e.dyn = Object.assign({}, e.dyn || {}, { gv: Object.assign({}, (e.dyn && e.dyn.gv) || {}, { [id]: v }) }); }); };
            const nm = (P, suf) => h('span', { 'data-noi18n': true }, (P.label || P.name || '#' + P.id) + (suf || ''));
            for (const P of bk.dyn.ag.params) {
              if (P.t === 'lin') num(nm(P), () => val(P.id), (v) => { if (v > 0) setGv(P.id, v); });
              else if (P.t === 'pt') { num(nm(P, ' X'), () => P.p1.x + val(P.id).x, (v) => setGv(P.id, { x: v - P.p1.x, y: val(P.id).y })); num(nm(P, ' Y'), () => P.p1.y + val(P.id).y, (v) => setGv(P.id, { x: val(P.id).x, y: v - P.p1.y })); }
              else if (P.t === 'xy') for (const k of ['x', 'y']) { const s = B.xySign(P, k), z = h('span', { 'data-noi18n': true }, P['l' + k] || (P.label || P.name || '#' + P.id) + ' ' + k.toUpperCase()); num(z, () => val(P.id)[k] * s, (v) => setGv(P.id, Object.assign({}, val(P.id), { [k]: v * s }))); }
              else if (P.t === 'pol') { num(nm(P, ' ' + CAD.t('(khoảng cách)')), () => val(P.id).d, (v) => { if (v > 0) setGv(P.id, { d: v, a: val(P.id).a }); }); num(nm(P, ' ' + CAD.t('(góc)')), () => +G.deg(val(P.id).a).toFixed(6), (v) => setGv(P.id, { d: val(P.id).d, a: G.normAng(G.rad(v)) })); }
              else if (P.t === 'rot') num(nm(P), () => +G.deg(val(P.id)).toFixed(6), (v) => setGv(P.id, G.normAng(G.rad(v))));
              else if (P.t === 'flip') { const sf = h('select'); sf.append(h('option', { value: '0' }, 'Không'), h('option', { value: '1' }, 'Có')); sf.value = val(P.id) ? '1' : '0'; sf.addEventListener('change', () => app.commit('PROPS', () => setGv(P.id, sf.value === '1'))); row(nm(P), sf); }
            }
          };
          const eL = B.linkRef(E.clone(e), d), dB = d.blocks[String(eL.name).toUpperCase()]; // khối *U: tham số của khối gốc
          if (eL.name !== e.name && dB.dyn.ag && dB.dyn.ag.params.some((P) => P.t !== 'al' && P.t !== 'bp')) { body.append(h('div', { class: 'cat' }, 'Khối động')); agProps(dB, eL); }
          if (B.isDyn(blk) && Object.keys(blk.dyn).some((k) => !['cp', 'al', 'bp', 'ag'].includes(k) || (k === 'ag' && blk.dyn.ag.params.some((P) => P.t !== 'al' && P.t !== 'bp')))) {
            const D = blk.dyn; body.append(h('div', { class: 'cat' }, 'Khối động'));
            const setDyn = (o) => app.commit('PROPS', () => { B.setDyn(e, d, o); });
            if (D.vis && D.vis.states.length) {
              const sv = h('select', { 'data-noi18n': true }); D.vis.states.forEach((st) => sv.append(h('option', { value: st.name }, CAD.I18N ? CAD.I18N.t(st.name) : st.name)));
              sv.value = B.visState(blk, e).name; sv.addEventListener('change', () => setDyn({ vis: sv.value })); row('Trạng thái hiển thị', sv);
            }
            if (D.flip) { const sf = h('select'); sf.append(h('option', { value: '0' }, 'Không'), h('option', { value: '1' }, 'Có')); sf.value = e.dyn && e.dyn.flip ? '1' : '0'; sf.addEventListener('change', () => setDyn({ flip: sf.value === '1' })); row('Lật', sf); }
            if (D.stretch) num('Khoảng cách kéo giãn', () => (e.dyn && typeof e.dyn.dist === 'number' ? e.dyn.dist : G.dist(D.stretch.p1, D.stretch.p2)), (v) => { if (v > 0) B.setDyn(e, d, { dist: v }); });
            if (D.array && D.stretch) row('Số phần tử mảng', h('input', { value: String(B.arrayCount(D, e)), readonly: true }));
            const LT = B.lookTables(D); for (const T of LT) {
              const sl = h('select', { 'data-noi18n': true }); const cur = B.lookupRow(blk, e, T);
              if (!cur) sl.append(h('option', { value: '' }, CAD.t('(tuỳ chỉnh)')));
              T.rows.forEach((r, i) => sl.append(h('option', { value: String(i) }, r.label))); sl.value = cur ? String(T.rows.indexOf(cur)) : '';
              sl.addEventListener('change', () => { const r = T.rows[+sl.value]; if (r) app.commit('PROPS', () => { B.keepPlace(e, d, () => B.applyLookup(e, r)); }); }); row(LT.length > 1 || T.name ? B.lookName(T, LT.indexOf(T)) : 'Bảng tra', sl);
            }
            if (D.xy) {
              num('Giá trị X (XY)', () => B.xyVal(D, e).x, (v) => { B.setDyn(e, d, { xy: { x: v, y: B.xyVal(D, e).y } }); });
              num('Giá trị Y (XY)', () => B.xyVal(D, e).y, (v) => { B.setDyn(e, d, { xy: { x: B.xyVal(D, e).x, y: v } }); });
              if (D.xy.array) { const c = B.xyCount(D, e); row('Mảng (cột × hàng)', h('input', { value: c.nx + ' × ' + c.ny, readonly: true, 'data-noi18n': true })); }
            }
            if (D.polar) {
              num('Khoảng cách (cực)', () => B.polarVal(D, e).d, (v) => { if (v > 0) B.setDyn(e, d, { polar: { d: v, a: B.polarVal(D, e).a } }); });
              num('Góc (cực)', () => +G.deg(B.polarVal(D, e).a).toFixed(6), (v) => { B.setDyn(e, d, { polar: { d: B.polarVal(D, e).d, a: G.normAng(G.rad(v)) } }); });
            }
            if (D.rot) num('Góc xoay (tham số)', () => +G.deg(e.dyn && typeof e.dyn.ang === 'number' ? e.dyn.ang : D.rot.a0 || 0).toFixed(6), (v) => { B.setDyn(e, d, { ang: G.normAng(G.rad(v)) }); });
            for (const P of D.user || []) { // tham số người dùng: tên do người dùng đặt (không dịch)
              const nm = h('span', { 'data-noi18n': true }, P.name); const put = (v) => { e.dyn = B.setUser(e.dyn, P.name, v); };
              if (P.t === 'text') { const ti = h('input', { value: B.userVal(P, e), 'data-noi18n': true }); ti.addEventListener('change', () => app.commit('PROPS', () => put(ti.value))); row(nm, ti); }
              else if (P.t === 'ang') num(nm, () => +G.deg(B.userVal(P, e)).toFixed(6), (v) => put(G.rad(v))); else num(nm, () => B.userVal(P, e), put);
            }
            if (D.ag) agProps(blk, e);
          }
          { // tham số kích thước (ràng buộc của khối): đổi giá trị thì giải lại hình của tham chiếu này
            const R = B.cpRef(e, d); if (R) {
              const cp = R.def.dyn.cp, V = B.cpVals(R, e), T = cp.table, inT = new Set(T ? T.cols : []); body.append(h('div', { class: 'cat' }, 'Tham số kích thước'));
              const set = (o) => app.commit('PROPS', () => { const er = B.setCp(e, d, o); if (er) app.print(CAD.t(er), 'err'); });
              if (T) { const st = h('select', { 'data-noi18n': true }); const cur = B.cpRow(R, e); if (cur < 0) st.append(h('option', { value: '' }, CAD.t('(tuỳ chỉnh)'))); T.rows.forEach((r, i) => st.append(h('option', { value: String(i) }, r.map(B.cellText).join(' · ')))); st.value = cur < 0 ? '' : String(cur); st.addEventListener('change', () => { const r = T.rows[+st.value]; if (r) set(Object.fromEntries(T.cols.map((n, i) => [n, r[i]]))); }); row('Bảng thuộc tính', st); }
              for (const q of cp.vars) {
                if (q.id == null) continue; const nm = h('span', { 'data-noi18n': true }, q.n), v = V && V.get(q.n.toUpperCase());
                if ((inT.has(q.n) && !T.free) || cp.lock) row(nm, h('input', { value: typeof v === 'number' ? G.fmt(v, 6) : String(v), readonly: true, 'data-noi18n': true }));
                else if (q.list) { const sl = h('select', { 'data-noi18n': true }); if (!q.list.some((x) => Math.abs(x - v) < 1e-9 * Math.max(1, Math.abs(x)))) sl.append(h('option', { value: '' }, G.fmt(v, 6))); q.list.forEach((x) => sl.append(h('option', { value: String(x) }, G.fmt(x, 6)))); const at = q.list.find((x) => Math.abs(x - v) < 1e-9 * Math.max(1, Math.abs(x))); sl.value = at == null ? '' : String(at); sl.addEventListener('change', () => { if (sl.value !== '') set({ [q.n]: +sl.value }); }); row(nm, sl); }
                else if (q.t === 'text') { const ti = h('input', { value: String(v), 'data-noi18n': true }); ti.addEventListener('change', () => set({ [q.n]: ti.value })); row(nm, ti); }
                else num(nm, () => v, (x) => { const er = B.setCp(e, d, { [q.n]: x }); if (er) app.print(CAD.t(er), 'err'); });
              }
            }
          }
          if (e.attPos && Object.keys(e.attPos).length) {
            const rb = h('button', { class: 'btn' }, 'Đặt lại vị trí thuộc tính'); rb.addEventListener('click', () => app.commit('PROPS', () => { delete e.attPos; })); row('', rb);
          }
          break;
        }
        case 'region': {
          num('Số đường bao', () => e.loops.length, null, true);
          num('Diện tích', () => E.area(e), null, true); num('Chu vi', () => E.length(e), null, true);
          num('Trọng tâm X', () => UC.toL(uc, E.geoCenter(e)).x, null, true); num('Trọng tâm Y', () => UC.toL(uc, E.geoCenter(e)).y, null, true);
          break;
        }
        case 'attdef': {
          txt('Tag', () => e.tag, (v) => { if (v.trim()) e.tag = v.trim().toUpperCase().replace(/\s+/g, '_'); });
          txt('Lời nhắc', () => e.prompt || '', (v) => { e.prompt = v; }); txt('Giá trị mặc định', () => e.def || '', (v) => { e.def = v; });
          num('Chiều cao', () => e.h, (v) => { if (v > 0) e.h = v; }); num('Góc xoay', () => degU(e.rot || 0), (v) => { e.rot = radU(v); });
          xy('Vị trí X', 'Vị trí Y', () => e.p);
          back('Chữ soi gương', E.backward(e), (v) => E.setBack(e, v));
          const sh = h('select'); sh.append(h('option', { value: '0' }, 'Không'), h('option', { value: '1' }, 'Có')); sh.value = e.hidden ? '1' : '0';
          sh.addEventListener('change', () => app.commit('PROPS', () => { if (sh.value === '1') e.hidden = true; else delete e.hidden; })); row('Ẩn', sh);
          const sk = h('select'); sk.append(h('option', { value: '0' }, 'Không'), h('option', { value: '1' }, 'Có')); sk.value = e.constant ? '1' : '0';
          sk.addEventListener('change', () => app.commit('PROPS', () => { if (sk.value === '1') e.constant = true; else delete e.constant; })); row('Hằng số', sk);
          break;
        }
        case 'hatch': {
          const HT = CAD.Hatch;
          const kind = h('select'); kind.append(h('option', { value: 'pat' }, 'Mẫu mặt cắt'), h('option', { value: 'grad' }, 'Gradient (chuyển màu)')); kind.value = e.grad ? 'grad' : 'pat';
          kind.addEventListener('change', () => app.commit('PROPS', () => {
            if (kind.value === 'grad') { e.grad = Object.assign({}, CAD.Commands.vars.grad); e.pat = 'SOLID'; delete e.pdef; delete e.cst; } else HT.setMany([e], { pat: CAD.Commands.vars.hatchPat || 'ANSI31' }, d);
          })); row('Kiểu tô', kind);
          if (e.grad) {
            const gs = h('select'); for (const [k, v] of Object.entries(HT.GRADS)) gs.append(h('option', { value: k }, `${k} — ${v}`)); gs.value = e.grad.name || 'LINEAR';
            gs.addEventListener('change', () => app.commit('PROPS', () => { e.grad.name = gs.value; })); row('Kiểu gradient', gs);
            const nc = h('select'); nc.append(h('option', { value: '2' }, 'Hai màu'), h('option', { value: '1' }, 'Một màu (pha sáng/tối)')); nc.value = e.grad.one ? '1' : '2';
            nc.addEventListener('change', () => app.commit('PROPS', () => { if (nc.value === '1') { e.grad.one = true; if (e.grad.tint == null) e.grad.tint = 0.75; } else delete e.grad.one; })); row('Số màu', nc);
            for (const [key, lbl] of e.grad.one ? [['c1', 'Màu']] : [['c1', 'Màu 1'], ['c2', 'Màu 2']]) {
              const ci = h('input', { type: 'color', value: e.grad[key] || '#000000' });
              ci.addEventListener('change', () => app.commit('PROPS', () => { e.grad[key] = ci.value; })); row(lbl, ci);
            }
            if (e.grad.one) {
              const tr = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: e.grad.tint == null ? 0.75 : e.grad.tint, title: '0 = pha đen · 0,5 = giữ màu · 1 = pha trắng' });
              tr.addEventListener('change', () => app.commit('PROPS', () => { e.grad.tint = +tr.value; })); row('Độ sáng', tr);
            }
            num('Góc', () => deg(e.ang || 0), (v) => { e.ang = G.rad(v); });
            const ce = h('select'); ce.append(h('option', { value: '1' }, 'Có'), h('option', { value: '0' }, 'Không')); ce.value = e.grad.shift ? '0' : '1';
            ce.addEventListener('change', () => app.commit('PROPS', () => { e.grad.shift = ce.value === '1' ? 0 : 0.25; })); row('Căn giữa', ce);
          } else {
            const usr = HT.isUser(e.pat), ps = h('select'); ps.append(h('option', { value: HT.USER }, 'User defined (đặt bước nét)')); for (const [k, v] of Object.entries(HT.PATTERNS)) ps.append(h('option', { value: k }, `${k} — ${v.d}${v.user ? ' (.pat)' : ''}`));
            const cur = usr ? HT.USER : String(e.pat || '').toUpperCase(); if (!usr && !HT.PATTERNS[cur]) ps.append(h('option', { value: cur }, `${cur}${e.pdef ? ' (kèm bản vẽ)' : ''}`)); ps.value = cur;
            ps.addEventListener('change', () => app.commit('PROPS', () => { HT.setMany([e], { pat: ps.value }, d); })); row('Mẫu', ps);
            const lb = h('button', { class: 'btn' }, 'Nạp mẫu .pat…'); lb.addEventListener('click', () => app.pickPatFiles()); row('', lb);
            if (usr) {
              const db = h('select'); db.append(h('option', { value: '0' }, 'Không'), h('option', { value: '1' }, 'Có')); db.value = HT.isDbl(e) ? '1' : '0'; db.title = 'Thêm các nét vuông góc với nét chính';
              db.addEventListener('change', () => app.commit('PROPS', () => { HT.setMany([e], { dbl: db.value === '1' }, d); })); row('Hai chiều', db);
            }
            if (!HT.isSolid(e)) row('Màu nền', this.bgSelect(e.bgc, (c) => app.commit('PROPS', () => { HT.setBg(e, c); })));
            num(usr ? 'Bước nét' : 'Tỉ lệ mẫu', () => e.scale || 1, (v) => { if (v > 0) e.scale = v; });
            num('Góc mẫu', () => deg(e.ang || 0), (v) => { HT.setMany([e], { ang: G.rad(v) }, d); }); // tính từ trục X của UCS lúc tô, như AutoCAD
            { const o = () => ({ x: (e.org || { x: 0 }).x, y: (e.org || { y: 0 }).y }), set = (k) => (v) => { const q = o(); putXY(q, k, v); e.org = q; }; num('Gốc mẫu X', () => UC.toL(uc, o()).x, set('x')); num('Gốc mẫu Y', () => UC.toL(uc, o()).y, set('y')); }
          }
          const il = h('select'); il.append(h('option', { value: '0' }, 'Normal (tô xen kẽ)'), h('option', { value: '1' }, 'Outer (chỉ vùng ngoài)'), h('option', { value: '2' }, 'Ignore (tô cả đảo)')); il.value = String(e.isl || 0);
          il.addEventListener('change', () => app.commit('PROPS', () => { HT.setIsl(e, +il.value); if (d.touch) d.touch(e); })); row('Kiểu đảo', il);
          const as = h('select'); as.append(h('option', { value: '1' }, 'Có'), h('option', { value: '0' }, 'Không')); as.value = e.assoc ? '1' : '0'; if (!e.assoc) as.disabled = true;
          as.title = 'Mặt cắt liên kết tự cập nhật khi sửa đường bao. Muốn liên kết lại: HATCHEDIT, chọn ASsociate hoặc New boundary.';
          as.addEventListener('change', () => app.commit('PROPS', () => { if (as.value === '0') delete e.assoc; })); row('Liên kết', as);
          { const b = h('button', { class: 'btn', title: 'HATCHEDIT: thêm, bỏ, đổi đường bao; liên kết; tách vùng' }, 'Sửa đường bao, tách vùng…'); b.addEventListener('click', () => app.runCommand('HATCHEDIT')); row('', b); }
          num('Số đường bao', () => e.loops.length, null, true);
          num('Diện tích', () => E.area(e), null, true); num('Chu vi', () => E.length(e), null, true);
          break;
        }
        case 'dim': {
          num('Giá trị đo', () => E.dimValue(e), null, true);
          { const { list, cur } = CAD.Syms.dimList(d); if (list.length > 1) {
            const ss = h('select'); for (const x of list) ss.append(h('option', { value: x.n }, x.n)); const cu = list.find((x) => x.n.toUpperCase() === String(e.dst || cur).toUpperCase()); ss.value = cu ? cu.n : cur;
            ss.addEventListener('change', () => app.commit('PROPS', () => { e.dst = ss.value; delete e.bg; delete e.bsig; delete e.ds; })); // đổi kiểu: bỏ hình khối *D và kiểu suy từ khối
            row('Kiểu kích thước', ss);
          } }
          txt('Ghi đè chữ', () => e.txt || '', (v) => { e.txt = v; });
          num('Góc chữ', () => +G.deg(e.ta || 0).toFixed(6), (v) => { E.setDimTa(d, e, G.rad(v)); });
          if (e.dt === 'linear' || e.dt === 'aligned') num('Góc đường gióng', () => +G.deg(e.ob || 0).toFixed(6), (v) => { const u = E.dimDir(e), a = G.rad(v); if (!a || Math.abs(u.x * Math.sin(a) - u.y * Math.cos(a)) > 0.01) E.setDimOb(d, e, a); });
          { // biến ghi đè riêng (DIMOVERRIDE): giá trị đang dùng; ô có ghi đè đánh dấu •
            const st = E.dimSt(d, e), k0 = (e.ov && e.ov.dimscale) || (st && st.dimscale) || 1, V = Object.assign({}, CAD.DEFAULT_DIMSTYLE, st, e.ov), ov = e.ov || {}, rad = e.dt === 'radius' || e.dt === 'diameter';
            if (e.ds) for (const f of ['dimtxt', 'dimasz']) if (ov[f] == null) V[f] = +(e.ds[f] / k0).toPrecision(6); if (e.ds && !ov.dimblk) V.dimblk = e.ds.dimblk;
            if (V.dimblk === 'tick') V.dimtsz = (e.ds && ov.dimtsz == null && e.ds.dimtsz ? +(e.ds.dimtsz / k0).toPrecision(6) : 0) || V.dimtsz || V.dimasz; const set = (k, v, t) => app.commit('DIMOVERRIDE', () => { E.setDimVar(d, e, k, v); if (t) E.setDimVar(d, e, 'dimtsz', t); }), mark = (k, l) => CAD.t(l) + (ov[k] != null ? ' •' : '');
            const vn = (k, l) => { const i = h('input', { type: 'text', value: String(V[k]), title: k.toUpperCase() }); i.addEventListener('change', () => { const q = CAD.dimVarOf(d, k, i.value); if (!q) { i.value = String(V[k]); app.print(CAD.t('Giá trị không hợp lệ.'), 'err'); return; } set(k, q.v, q.tsz); }); i.addEventListener('keydown', (ev) => ev.stopPropagation()); row(mark(k, l), i); };
            const vs = (k, l, L) => { const i = h('select', { title: k.toUpperCase() }); for (const [v, t] of L) i.append(h('option', { value: v }, CAD.t(t))); const c = String(V[k]); if (!L.some(([v]) => String(v) === c)) i.append(h('option', { value: c }, c)); i.value = c; i.addEventListener('change', () => set(k, k === 'dimblk' ? i.value : +i.value)); row(mark(k, l), i); };
            body.append(h('div', { class: 'cat' }, 'Ghi đè kiểu (•)'));
            vn('dimscale', 'Tỉ lệ tổng'); vn('dimtxt', 'Cao chữ'); vn('dimasz', 'Cỡ mũi tên'); vs('dimblk', 'Ký hiệu đầu', [['closed', 'Mũi tên đặc (Cơ khí)'], ['tick', 'Gạch chéo (Kiến trúc)'], ...E.Arrows.list]);
            if (e.dt === 'angular') vn('dimadec', 'TP góc'); else vn('dimdec', 'Số thập phân'); vn('dimgap', 'Khe chữ'); if (!rad) { vn('dimexo', 'Hở đường gióng'); vn('dimexe', 'Vượt đường gióng'); } if (V.dimblk === 'tick') { vn('dimtsz', 'Cỡ gạch chéo'); if (!rad && e.dt !== 'angular') vn('dimdle', 'Vượt đường KT'); }
            vs('dimtad', 'Chữ so với đường KT', [[1, 'Trên đường kích thước'], [0, 'Giữa đường kích thước'], [4, 'Dưới đường kích thước']]); if (!rad) vs('dimjust', 'Chữ dọc đường KT', [[0, 'Giữa hai đường gióng'], [1, 'Cạnh đường gióng thứ nhất'], [2, 'Cạnh đường gióng thứ hai'], [3, 'Dọc đường gióng thứ nhất'], [4, 'Dọc đường gióng thứ hai']]);
            if (!rad) { vs('dimse1', 'Đường gióng 1', [[0, 'Hiện'], [1, 'Ẩn']]); vs('dimse2', 'Đường gióng 2', [[0, 'Hiện'], [1, 'Ẩn']]); vs('dimsd1', 'Nửa đường KT 1', [[0, 'Hiện'], [1, 'Ẩn']]); vs('dimsd2', 'Nửa đường KT 2', [[0, 'Hiện'], [1, 'Ẩn']]); }
            vs('dimclrd', 'Màu đường KT', dimCols()); if (!rad) vs('dimclre', 'Màu đường gióng', dimCols()); vs('dimclrt', 'Màu chữ', dimCols()); vs('dimtfill', 'Nền chữ', FILLS); if (V.dimtfill === 2) vs('dimtfillclr', 'Màu nền chữ', dimCols()); if (e.dt !== 'angular') { vn('dimlfac', 'Hệ số đo'); vn('dimrnd', 'Làm tròn'); }
            vs('dimtmove', 'Khi dời chữ', [[0, 'Đường kích thước đi theo'], [1, 'Có đường dẫn'], [2, 'Để tự do']]);
            if (e.ov || e.ovx) { const b = h('button', { class: 'btn' }, 'Bỏ ghi đè'); b.addEventListener('click', () => app.commit('DIMOVERRIDE', () => E.clearDimVars(e))); row('', b); }
            if (!rad && e.tp) { const b = h('button', { class: 'btn' }, 'Đưa chữ về chỗ cũ'); b.addEventListener('click', () => app.commit('DIMTEDIT', () => E.dimHome(d, e))); row('', b); }
          }
          if (e.dt === 'angular') break;
          body.append(h('div', { class: 'cat' }, 'Dung sai'));
          const t = e.tol || { mode: 'none' };
          const ms = h('select'); for (const [k, v] of Object.entries(CAD.Tol.TOL_MODES)) ms.append(h('option', { value: k }, v)); ms.value = t.mode || 'none';
          ms.addEventListener('change', () => app.commit('DIMTOL', () => {
            const m = ms.value; if (m === 'none') { delete e.tol; return; }
            const o = { mode: m, up: t.up != null ? t.up : 0.1, lo: t.lo != null ? t.lo : (m === 'dev' || m === 'limits' ? -0.1 : 0) };
            if (m === 'fit') { o.fit = t.fit || 'H7'; o.showDev = t.showDev !== false; }
            e.tol = o;
          }));
          row('Kiểu', ms);
          if (t.mode === 'sym') num('Dung sai ±', () => t.up || 0, (v) => { e.tol.up = Math.abs(v); });
          if (t.mode === 'dev' || t.mode === 'limits') { num('Sai lệch trên', () => t.up || 0, (v) => { e.tol.up = v; }); num('Sai lệch dưới', () => t.lo || 0, (v) => { e.tol.lo = v; }); }
          if (t.mode === 'fit') {
            const fi = h('input', { type: 'text', value: t.fit || '', list: 'isoClasses' });
            fi.addEventListener('change', () => { const c = fi.value.trim(); const D = E.dimValue(e); if (!(c.includes('/') ? CAD.ISO286.fit(c, D) : CAD.ISO286.deviations(c, D))) { app.print(`"${c}" không có trong ISO 286 cho ${G.fmt(D, 3)} mm.`, 'err'); fi.value = t.fit || ''; return; } app.commit('DIMTOL', () => { e.tol.fit = c; }); });
            row('Miền ISO', fi);
            const cb = h('input', { type: 'checkbox' }); cb.checked = t.showDev !== false; cb.addEventListener('change', () => app.commit('DIMTOL', () => { e.tol.showDev = cb.checked; }));
            row('Hiện sai lệch', cb);
          }
          const dv = CAD.Tol.dimDeviation(e);
          if (dv) { const v = E.dimValue(e); num('Lớn nhất', () => v + dv.up, null, true); num('Nhỏ nhất', () => v + dv.lo, null, true); num('Miền dung sai', () => dv.up - dv.lo, null, true); }
          break;
        }
        case 'vport': {
          const LY = CAD.Layout;
          // Ô tỉ lệ: chọn tỉ lệ chuẩn trong danh sách hoặc gõ tuỳ ý (1:30, 1/75, 3:1, 0.04); Enter / rời ô để áp dụng
          const cur = LY.scaleLabel(e.scale); const dl = h('datalist', { id: 'vpScales' }); LY.SCALES.forEach((s) => dl.append(h('option', { value: LY.scaleLabel(s) })));
          const ss = h('input', { type: 'text', value: cur, list: 'vpScales', placeholder: CAD.t('vd 1:30, 1:75, 3:1'), title: CAD.t('Chọn trong danh sách hoặc gõ tỉ lệ bất kỳ, Enter để áp dụng') });
          ss.addEventListener('focus', () => ss.select());
          const apply = () => { const t = ss.value.trim(); if (!t || t === cur) return; const s2 = LY.parseScale(t);
            if (!s2) { app.print(CAD.t('Tỉ lệ không hợp lệ: ') + t, 'err'); ss.value = cur; return; }
            if (e.locked) { app.print(CAD.t('Khung nhìn đang khoá tỉ lệ.'), 'err'); ss.value = cur; return; }
            app.commit('VPSCALE', () => { e.scale = s2; }); app.print(CAD.t('Tỉ lệ khung nhìn: ') + LY.scaleLabel(s2)); };
          ss.addEventListener('change', apply); ss.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') { apply(); ss.blur(); } if (ev.key === 'Escape') { ss.value = cur; ss.blur(); } });
          row('Tỉ lệ', h('div', { style: 'display:flex;flex:1' }, ss, dl));
          xy('Tâm giấy X', 'Tâm giấy Y', () => e.p);
          const clp = LY.vportClip(e);
          num('Rộng (mm)', () => e.w, (v) => { if (v > 0) e.w = v; }, !!clp); num('Cao (mm)', () => e.h, (v) => { if (v > 0) e.h = v; }, !!clp);
          num('Góc xoay hình (°)', () => +G.deg(LY.twistOf(e)).toFixed(6), (v) => { const c = LY.paperToModel(e, e.p); const t = G.normAng(G.rad(v)); if (Math.abs(t) < 1e-12 || Math.abs(t - G.TAU) < 1e-12) delete e.twist; else e.twist = t; e.vc = c; });
          { const UC = CAD.UCS, s = h('select', { title: 'UCS dùng khi sửa bên trong khung nhìn này' }, h('option', { value: '' }, 'Theo mô hình'), ...UC.opts(d, e.uc).map(([k, l]) => h('option', { value: k, 'data-noi18n': true }, l))); s.value = e.uv0 ? '' : UC.keyOf(d, e.uc);
            s.addEventListener('change', () => { if (s.value === 'S' && !e.uv0) return; app.commit('UCSVP', () => { if (!s.value) { e.uv0 = 1; return; } delete e.uv0; if (s.value === 'S') return; const q = UC.ofKey(d, s.value); if (UC.isWorld(q) && !q.n) delete e.uc; else e.uc = q; }); }); row('UCS', s); }
          if (clp) row('Đường cắt', h('div', { style: 'display:flex;gap:4px;align-items:center' }, h('span', {}, CAD.t(`Đa giác ${clp.length} đỉnh`)),
            h('button', { class: 'btn', onclick: () => { app.selection.clear(); app.selection.add(e.id); app.runScript('VPCLIP\nDelete\n'); } }, 'Bỏ cắt')));
          { // layer đóng băng riêng trong khung nhìn này (VPLAYER)
            const box = h('div', { class: 'vpFrz' }); const fz = new Set(e.frz || []);
            for (const l of d.layers) {
              const cb = h('input', { type: 'checkbox' }); cb.checked = fz.has(l.name);
              cb.addEventListener('change', () => app.commit('VPLAYER', () => { const st = new Set(e.frz || []); if (cb.checked) st.add(l.name); else st.delete(l.name); if (st.size) e.frz = [...st]; else delete e.frz; }));
              box.append(h('label', { class: 'vpFrzRow', 'data-noi18n': true }, cb, ' ' + l.name));
            }
            row(CAD.t(`Đóng băng layer (${fz.size})`), box);
          }
          { // ghi đè màu / nét / độ dày layer riêng của khung nhìn này (VPLAYER Color / Ltype / LWeight)
            const ov = Object.entries(e.lov || {}).filter(([, o]) => o && Object.keys(o).length);
            const box = h('div', { class: 'vpFrz' });
            for (const [n, o] of ov) box.append(h('div', { class: 'vpFrzRow' }, h('span', { 'data-noi18n': true }, n + ': '), CAD.lovText ? CAD.lovText(o) : ''));
            box.append(h('div', { style: 'display:flex;gap:4px;margin-top:3px' },
              h('button', { class: 'btn', onclick: () => { app.selection.clear(); app.runCommand('VPLAYER'); } }, 'Ghi đè…'),
              ov.length ? h('button', { class: 'btn', onclick: () => app.commit('VPLAYER', () => { delete e.lov; }) }, 'Bỏ hết ghi đè') : ''));
            row(CAD.t(`Ghi đè layer (${ov.length})`), box);
          }
          num('Tâm mô hình X', () => e.vc.x, (v) => { e.vc.x = v; }); num('Tâm mô hình Y', () => e.vc.y, (v) => { e.vc.y = v; });
          row('', h('div', { style: 'display:flex;gap:4px;flex-wrap:wrap' },
            h('button', { class: 'btn', onclick: () => app.commit('VPSCALE', () => { const nv = LY.fitVport(d, e); e.vc = nv.vc; e.scale = nv.scale; }) }, 'Căn toàn bản vẽ'),
            h('button', { class: 'btn', onclick: () => { app.selection.clear(); app.selection.add(e.id); app.runCommand('VPFULL'); } }, 'Mở rộng ra vùng vẽ'),
            h('button', { class: 'btn', onclick: () => app.enterVport(e) }, 'Sửa trong khung nhìn'),
            h('button', { class: 'btn', onclick: () => { app.runCommand('MSPACEMODEL'); } }, 'Mở trong Model')));
          { const lk = h('input', { type: 'checkbox' }); lk.checked = !!e.locked; lk.addEventListener('change', () => app.commit('PROPS', () => { e.locked = lk.checked; })); row('Khoá tỉ lệ', lk); }
          break;
        }
        case 'tblock': {
          const LY = CAD.Layout;
          const ss = h('select'); LY.tbStyleOptions().forEach(([k, n]) => ss.append(h('option', { value: k }, n))); ss.value = e.style;
          const Lo = d.curLayout(); const refit = (fn) => { const s = Lo ? LY.snapLayout(Lo) : null; fn(); if (Lo) LY.fitToSheet(Lo, s); };
          ss.addEventListener('change', () => {
            if (!/^U:/.test(ss.value) || !Lo) { app.commit('PROPS', () => refit(() => { e.style = ss.value; })); return; }
            let ne = null; app.commit('TITLEBLOCK', () => { ne = LY.setTBStyle(d, Lo, ss.value); }); // mẫu riêng: thay khung tên bằng khối mẫu, chọn khối mới
            if (ne) { app.selection.clear(); app.selection.add(ne.id); } this.refreshAll();
          }); row('Kiểu', ss);
          num('Lề trái', () => e.ml ?? 25, (v) => { if (v >= 0) refit(() => { e.ml = v; }); }); num('Lề khác', () => e.mo ?? 10, (v) => { if (v >= 0) refit(() => { e.mo = v; }); });
          body.append(h('div', { class: 'cat' }, 'Nội dung khung tên'));
          const keys = [...new Set((LY.STYLES[e.style] || LY.STYLES.CK).cells.map((c) => c.k).filter(Boolean))];
          for (const k of keys) { const inpF = h('input', { type: 'text', value: (e.f || {})[k] || '', placeholder: LY.fieldValue(e, k, d) }); inpF.addEventListener('change', () => app.commit('PROPS', () => { e.f = Object.assign({}, e.f, { [k]: inpF.value }); })); row(LY.FIELDS[k] || k, inpF); }
          break;
        }
        case 'image': {
          const I = CAD.Image, pct = (n, k, df) => num(n, () => e[k] ?? df, (v) => { if (v >= 0 && v <= 100) e[k] = Math.round(v); }), Z = I.dims(e), st = I.get(e, d).st;
          row(e.pg != null ? 'Tệp PDF' : 'Tệp ảnh', h('input', { readonly: true, value: e.path, title: e.path })); row('Nạp tệp', h('button', { class: 'btn', onclick: () => { app.commit('PROPS', () => I.setUnload(d, e, !e.ul)); d._imgRep = null; app.loadImages(d); app.view.refreshGeometry(); this.refreshProps && this.refreshProps(); } }, e.ul ? 'Nạp lại' : 'Gỡ tạm')); if (st !== 'ok' && st !== 'off') row('', h('button', { class: 'btn', onclick: () => app.pickImages(false) }, e.pg != null ? 'Chọn tệp PDF…' : 'Chọn tệp ảnh…'));
          xy('Vị trí X', 'Vị trí Y', () => e.p);
          const sc = (k) => CAD.E.transform(e, [k, 0, 0, k, e.p.x * (1 - k), e.p.y * (1 - k)]); num('Rộng', () => Z.w, (v) => { if (v > 0) sc(v / Z.w); }); num('Cao', () => Z.h, (v) => { if (v > 0) sc(v / Z.h); });
          num('Góc xoay', () => degU(Z.rot), (v) => { const a = radU(v) - Z.rot, p = e.p; e.u = G.rot(e.u, { x: 0, y: 0 }, a); e.v = G.rot(e.v, { x: 0, y: 0 }, a); e.p = p; });
          if (e.pg != null) {
            const r = I.get(e, d), n = r.pdf ? r.pdf.n : 1, s = h('select', {}, ...Array.from({ length: Math.min(n, 2000) }, (_, i) => h('option', { value: String(i + 1) }, String(i + 1)))); s.value = String(I.pageOf(e, r) + 1); s.addEventListener('change', () => app.commit('PROPS', () => { e.pg = s.value; if (r.pdf) I.fit(e, r); })); row('Trang', s);
            num('Tỉ lệ', () => G.len(e.u) * 72, (v) => { if (v > 0) sc(v / (G.len(e.u) * 72)); }); pct('Tương phản', 'ct', 100); pct('Độ mờ', 'fd', 0);
            const yes = (t, f, g) => { const s = h('select', {}, h('option', { value: '1' }, 'Bật'), h('option', { value: '0' }, 'Tắt')); s.value = f() ? '1' : '0'; s.addEventListener('change', () => app.commit('PROPS', () => g(+s.value))); row(t, s); }; yes('Hiện', () => e.fl & 1, (v) => { e.fl = v ? 9 : 8; }); yes('Đơn sắc', () => e.mono, (v) => { if (v) e.mono = 1; else delete e.mono; }); yes('Đổi màu theo nền', () => e.adj, (v) => { if (v) e.adj = 1; else delete e.adj; });
            if (e.clip) yes('Vùng cắt', () => e.con, (v) => { e.con = v; }); { const L = I.layers(e, d); if (L.length) row('Lớp trong PDF', h('button', { class: 'btn', onclick: () => this.uLayersDialog() }, `${L.filter((l) => l.on).length}/${L.length}…`)); } break;
          }
          row('Điểm ảnh', h('input', { readonly: true, value: `${e.px.x} × ${e.px.y}` })); pct('Độ sáng', 'br', 50); pct('Tương phản', 'cn', 50); pct('Độ mờ', 'fd', 0);
          { const s = h('select', {}, h('option', { value: '1' }, 'Bật'), h('option', { value: '0' }, 'Tắt')); s.value = e.fl & 8 ? '1' : '0'; s.addEventListener('change', () => app.commit('PROPS', () => { const f = e.fl == null ? 7 : e.fl; e.fl = +s.value ? f | 8 : f & ~8; })); row('Nền trong suốt', s); }
          if (e.clip) { const s = h('select', {}, h('option', { value: '1' }, 'Bật'), h('option', { value: '0' }, 'Tắt')); s.value = e.con ? '1' : '0'; s.addEventListener('change', () => app.commit('IMAGECLIP', () => { e.con = +s.value; })); row('Vùng cắt', s); }
          break;
        }
        case 'mleader': {
          const ML = CAD.MLeader, F = e.F, setF = (O, c) => (v) => { O[c] = v; }, sty = h('select'); for (const s of ML.list(d)) sty.append(h('option', { value: s.n }, s.n)); sty.value = e.sn || 'Standard'; sty.addEventListener('change', () => app.commit('PROPS', () => ML.restyle(e, sty.value, d))); row('Kiểu đường dẫn', sty);
          const lt = h('select', {}, ...[[1, 'Thẳng'], [2, 'Đường cong'], [0, 'Không vẽ']].map(([v, t]) => h('option', { value: v }, t))); lt.value = String(F[170] ?? 1); lt.addEventListener('change', () => app.commit('PROPS', () => { F[170] = +lt.value; })); row('Loại đường dẫn', lt);
          row('Số nhánh', h('input', { readonly: true, value: e.L.reduce((a, l) => a + l.ln.length, 0) })); num('Cỡ mũi tên', () => e.C[140], (v) => { if (v >= 0) { e.C[140] = v; F[42] = v / (F[45] || 1); } });
          const LN = e.L.flatMap((l, i) => l.ln.map((n, j) => [i, j])); if (LN.length > 1) { // thuộc tính riêng của từng nhánh
            const w = this._mlLine && this._mlLine.id === e.id && LN[this._mlLine.k] ? this._mlLine.k : 0, [li, lj] = LN[w], pk = h('select', {}, ...LN.map((q, k) => h('option', { value: k }, `${CAD.t('Nhánh')} ${k + 1}`))); pk.value = String(w); pk.addEventListener('change', () => { this._mlLine = { id: e.id, k: +pk.value }; this.refreshProps(); }); row('Thuộc tính riêng', pk);
            const put = (key) => (v) => app.commit('PROPS', () => ML.setLine(e, li, lj, key, v, d)), sel = (l, key, L) => { const q = ML.lineProp(e, li, lj, key), s = h('select', {}, h('option', { value: '' }, 'Theo đường dẫn'), ...L.map(([k, t]) => h('option', { value: k }, t))); s.value = q.own ? String(q.v) : ''; s.addEventListener('change', () => put(key)(s.value === '' ? undefined : key === 'ah' ? s.value : +s.value)); row(l, s); };
            sel('Loại của nhánh', 'typ', [[1, 'Thẳng'], [2, 'Đường cong'], [0, 'Không vẽ']]); sel('Ký hiệu đầu của nhánh', 'ah', [['closed', 'Mũi tên đặc (Cơ khí)'], ...CAD.E.Arrows.list]);
            { const q = ML.lineProp(e, li, lj, 'asz'), i = h('input', { type: 'number', step: 'any', value: q.own ? G.fmt(q.v, p) : '', placeholder: G.fmt(q.v, p) }); i.addEventListener('change', () => { const v = parseFloat(i.value); put('asz')(v >= 0 ? v : undefined); }); row('Cỡ mũi tên của nhánh', i); }
            { const q = ML.lineProp(e, li, lj, 'col'), s = this.bgSelect(q.own ? q.v : null, (v) => put('col')(v == null ? undefined : v)); s.querySelector('option').textContent = CAD.t('Theo đường dẫn'); if (q.own && typeof q.v === 'string' && q.v[0] !== '#') s.querySelector('select').value = ''; row('Màu của nhánh', s); }
          }
          if (e.L.length) num('Dài đoạn ngang', () => e.L[0].k, (v) => { if (v >= 0) ML.setDogleg(e, v, d); });
          if (e.tx) { num('Cao chữ', () => e.C[41], setF(e.C, 41)); num('Bề rộng khung', () => e.tx.F[43] || 0, (v) => { if (v >= 0) e.tx.F[43] = v; }); row('', h('button', { class: 'btn', onclick: () => this.mleaderText(e) }, 'Soạn chữ…')); const fr = h('input', { type: 'checkbox' }); fr.checked = !!F[292]; fr.addEventListener('change', () => app.commit('PROPS', () => { F[292] = fr.checked ? 1 : 0; })); row('Khung quanh chữ', fr); back('Chữ soi gương', e.tx.nz < 0, (v) => ML.setBack(e, v, d)); }
          if (e.bk) { row('Khối', h('input', { readonly: true, value: e.bk.n })); (e.at || []).forEach((a) => { const i = h('input', { type: 'text', value: a.v, 'data-noi18n': true }); i.addEventListener('change', () => app.commit('ATTEDIT', () => { a.v = i.value; })); row(a.t, i); }); }
          break;
        }
        case 'fcf': {
          xy('Vị trí X', 'Vị trí Y', () => e.p);
          num('Cao chữ', () => e.h || 2.5, (v) => { if (v > 0) e.h = v; }); num('Góc xoay', () => degU(e.rot || 0), (v) => { e.rot = radU(v); }); back('Khung soi gương', !!e.bw, (v) => CAD.Tol.setBack(e, v));
          e.rows.forEach((r, i) => row(`Hàng ${i + 1}`, h('input', { readonly: true, value: `${CAD.Tol.GDT[r.sym].n}: ${r.dia ? 'Ø' : ''}${r.tol}${r.mod ? ' ' + r.mod : ''}${r.datums.length ? ' | ' + r.datums.join(' | ') : ''}` })));
          row('', h('button', { class: 'btn', onclick: () => this.tolDialog(e) }, 'Sửa khung dung sai…'));
          break;
        }
      }
    }

    /* ---------- Hộp thoại chung ---------- */
    /** onClose: gọi khi đóng bằng × hoặc Esc */
    modal(title, body, buttons, onClose) {
      const m = $('#modal'), box = $('#modalBox'); box.innerHTML = '';
      const close = () => { m.classList.add('hidden'); this.app.focusCanvas(); };
      const hd = h('div', { class: 'dlg-h' }, h('span', {}, title), h('button', { onclick: () => { close(); if (onClose) onClose(); } }, '×'));
      const ft = h('div', { class: 'dlg-f' });
      for (const [lbl, fn, primary] of buttons || [['Đóng', null, true]]) ft.append(h('button', { class: 'btn' + (primary ? ' primary' : ''), onclick: () => { if (!fn || fn() !== false) close(); } }, lbl));
      box.append(hd, h('div', { class: 'dlg' }, body), ft);
      m.classList.remove('hidden');
      m.onkeydown = (ev) => { if (ev.key === 'Escape') { close(); if (onClose) onClose(); } ev.stopPropagation(); };
      setTimeout(() => { const f = box.querySelector('input,select'); if (f) f.focus(); }, 0);
      return close;
    }
    /** Ô soạn chữ nhiều dòng, định dạng từng đoạn. o: { e: đối tượng, isNew: chưa có trong bản vẽ, done(e) } */
    mtextDialog(o) {
      const app = this.app, d = app.doc, ME = CAD.MEdit, e = o.e, m = e.mt || {}, F4 = (x) => String(+(+x || 0).toFixed(6)), colorOf = (c) => uiInk((c === 'BYLAYER' || c === 'BYBLOCK' ? d.colorOf(Object.assign({}, e, { color: c === 'BYLAYER' ? 'BYLAYER' : e.color })) : typeof c === 'number' ? CAD.ACI[c] : c));
      if (!o.isNew && !d.isEditable(e)) { app.print('Đối tượng nằm trên layer bị khoá.', 'err'); return; }
      const M0 = ME.read(e, d, true), el = h('div', { 'data-noi18n': true }), hold = (b) => { b.addEventListener('mousedown', (ev) => ev.preventDefault()); return b; };
      const btn = (t, title, fn, css) => hold(h('button', { class: 'btn mtB', type: 'button', title, style: css || '', onclick: () => { fn(); } }, t));
      const fonts = CAD.Fonts.families().map((x) => x.n); if (!fonts.length) fonts.push('Arial', 'Courier New', 'Tahoma', 'Times New Roman'); for (const P of M0) for (const q of P.ch) { const n = q.st.raw && q.st.raw.split('|')[0]; if (n && !fonts.includes(n)) fonts.push(n); }
      const fs = h('select', { title: 'Phông', 'data-noi18n': true, style: 'width:130px' }, h('option', { value: '' }, CAD.t('Theo kiểu chữ')), ...fonts.map((f) => h('option', { value: f }, f))), hh = h('input', { type: 'number', step: 'any', min: 0, title: 'Chiều cao chữ', style: 'width:72px' });
      const cs = h('select', { title: 'Màu', style: 'width:120px' }, h('option', { value: '' }, 'Theo đối tượng'), h('option', { value: 'BYLAYER' }, 'ByLayer'), ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => h('option', { value: i, style: `color:${CAD.ACI[i]}` }, `■ ${i} ${CAD.aciName[i]}`)), h('option', { value: '#' }, 'Màu RGB')), cp = h('input', { type: 'color', title: 'Màu RGB', value: '#ff0000', style: 'width:34px;padding:1px' });
      let ed = null; const B = {}, sync = () => {
        if (!ed) return; const { st, p } = ed.cur(), n = st.raw ? st.raw.split('|')[0] : ''; if (n && ![...fs.options].some((x) => x.value === n)) fs.append(h('option', { value: n }, n)); fs.value = n; if (document.activeElement !== hh) hh.value = F4(st.h);
        const c = st.col; if (typeof c === 'number' && c > 9 && ![...cs.options].some((x) => x.value === String(c))) cs.append(h('option', { value: c, style: `color:${CAD.ACI[c]}` }, `■ ${c}`)); cs.value = c == null || c === 'BYBLOCK' ? '' : typeof c === 'string' && c[0] === '#' ? '#' : String(c); if (typeof c === 'string' && c[0] === '#') cp.value = c;
        for (const k of ['b', 'i', 'u', 'o', 'k']) B[k].classList.toggle('on', !!st[k]); for (const k of ['l', 'c', 'r']) B['q' + k].classList.toggle('on', p.q === k);
      };
      const shx = (f) => /\.shx/i.test(f); fs.addEventListener('change', () => ed.format(Object.assign({ raw: fs.value || null }, shx(fs.value) ? { b: false, i: false } : {}))); hh.addEventListener('change', () => { const v = parseFloat(hh.value); if (v > 0) ed.format({ h: v }); });
      cs.addEventListener('change', () => ed.format({ col: cs.value === '' ? null : cs.value === '#' ? cp.value : /^\d+$/.test(cs.value) ? +cs.value : cs.value })); cp.addEventListener('change', () => ed.format({ col: cp.value }));
      B.b = btn('B', 'Đậm (Ctrl+B)', () => ed.toggle('b'), 'font-weight:700'); B.i = btn('I', 'Nghiêng (Ctrl+I)', () => ed.toggle('i'), 'font-style:italic'); B.u = btn('U', 'Gạch dưới (Ctrl+U)', () => ed.toggle('u'), 'text-decoration:underline'); B.o = btn('O', 'Gạch trên', () => ed.toggle('o'), 'text-decoration:overline'); B.k = btn('S', 'Gạch ngang', () => ed.toggle('k'), 'text-decoration:line-through');
      const al = (k, t) => { B['q' + k] = btn({ l: '⇤', c: '↔', r: '⇥' }[k], t, () => ed.para({ q: ed.cur().p.q === k ? null : k })); return B['q' + k]; };
      const bar = h('div', { class: 'mtBar' }, fs, hh, B.b, B.i, B.u, B.o, B.k, cs, cp, btn('a/b', 'Phân số: chọn chữ dạng a/b, a#b hoặc a^b', () => { if (!ed.stack()) app.print('Chọn chữ có dạng a/b, a#b hoặc a^b để tạo phân số.', 'err'); }), al('l', 'Căn đoạn sang trái'), al('c', 'Căn đoạn vào giữa'), al('r', 'Căn đoạn sang phải'), ...['Ø', '°', '±'].map((c) => btn(c, 'Chèn ký hiệu', () => ed.insert(c))), btn('⇥¶', 'Ngắt cột', () => ed.colBreak()), ...(CAD.Field && this.fieldDialog ? [btn('Trường…', 'Chèn trường tự động vào chỗ con trỏ; đang chọn một trường thì sửa trường đó', () => field())] : []), btn('↶', 'Hoàn tác', () => ed.undo(-1)), btn('↷', 'Làm lại', () => ed.undo(1)));
      // khung, cột, nền
      const inp = (v, st) => h('input', Object.assign({ type: 'number', step: 'any', min: 0, value: v == null ? '' : F4(v) }, st || {})), sel = (v, L) => { const s = h('select', {}, ...L.map(([k, t]) => h('option', { value: k }, t))); s.value = String(v); return s; };
      const C0 = m.col, wI = inp(m.w || 0), jS = sel(`${(e.ha === 4 ? 1 : e.ha || 0)},${e.mt || e.va ? e.va || 3 : 3}`, [['0,3', 'Trên trái'], ['1,3', 'Trên giữa'], ['2,3', 'Trên phải'], ['0,2', 'Giữa trái'], ['1,2', 'Chính giữa'], ['2,2', 'Giữa phải'], ['0,1', 'Dưới trái'], ['1,1', 'Dưới giữa'], ['2,1', 'Dưới phải']]), j0 = jS.value;
      const kS = sel(!C0 ? '0' : C0.t === 1 ? '1' : C0.a ? '2' : '3', [['0', 'Không chia cột'], ['1', 'Cột tĩnh'], ['2', 'Cột động (cao bằng nhau)'], ...(C0 && C0.t === 2 && !C0.a ? [['3', 'Cột động (cao riêng)']] : [])]), k0 = kS.value;
      const nI = inp(C0 ? C0.n || 2 : 2, { step: 1, min: 1 }), cw = inp(C0 ? C0.w : m.w > 0 ? m.w : 30 * e.h), cg = inp(C0 ? C0.g : 2.5 * e.h), cH = inp(C0 && C0.H > 0 ? C0.H : 20 * e.h);
      const b0 = m.bg, on0 = !!(b0 && b0.f & 3), bS = sel(!on0 ? '0' : b0.f & 2 ? '2' : '1', [['0', 'Không'], ['1', 'Tô màu'], ['2', 'Màu nền bản vẽ']]), bC = h('select'), bcs = b0 && b0.tc == null && b0.c != null && b0.c !== 256 && b0.c !== 0 ? b0.c : 1, bF = inp(b0 ? b0.s : 1.5, { min: 1, max: 5, step: 0.1 }), fr = h('input', { type: 'checkbox' }); this.colorOptions(bC, bcs, false); [...bC.options].forEach((x) => { if (x.value === 'MORE') x.remove(); }); if (b0 && (b0.tc != null || b0.c === 256 || b0.c === 0)) { bC.append(h('option', { value: 'KEEP' }, b0.tc != null ? '#' + b0.tc.toString(16).padStart(6, '0') : 'ByLayer')); bC.value = 'KEEP'; } fr.checked = !!(b0 && b0.f & 16);
      const f = (t, x) => h('label', { class: 'mtF' }, h('span', {}, t), x), colF = [f('Số cột', nI), f('Rộng cột', cw), f('Khoảng cách cột', cg), f('Cao cột', cH)], bgF = [f('Màu nền', bC), f('Hệ số lề nền', bF)], wF = f('Bề rộng khung (0: không giới hạn)', wI);
      const show = () => { const k = kS.value; wF.style.display = k === '0' ? '' : 'none'; colF.forEach((x, i) => { x.style.display = k === '0' || (i === 0 && k !== '1') || (i === 3 && k === '3') ? 'none' : ''; }); bgF[0].style.display = bS.value === '1' ? '' : 'none'; bgF[1].style.display = bS.value !== '0' || fr.checked ? '' : 'none'; }; for (const x of [kS, bS, fr]) x.addEventListener('change', show);
      const body = h('div', { class: 'mtDlg' }, bar, el, h('div', { class: 'mtOpt' }, f('Điểm căn', jS), wF, f('Cột', kS), ...colF, f('Nền che', bS), ...bgF, h('label', { class: 'mtF chk' }, fr, h('span', {}, 'Khung quanh chữ')))); show();
      const opts = () => {
        const [ha, va] = jS.value.split(',').map(Number), r = {}, P = (x, z) => { const v = parseFloat(x.value); return v > 0 ? v : z; }; if (jS.value !== j0) { r.ha = ha; r.va = va; r.force = true; }
        if (kS.value === '0') { if (C0) r.col = null; const w = Math.max(0, parseFloat(wI.value) || 0); if (Math.abs(w - (C0 ? -1 : m.w || 0)) > 1e-6) r.w = w; } else if (kS.value === k0 && [nI, cw, cg, cH].every((x) => x.value === x.defaultValue)) { /* giữ nguyên */ } else r.col = Object.assign({}, C0 || {}, { t: kS.value === '1' ? 1 : 2, a: kS.value === '2' ? 1 : 0, n: Math.max(1, Math.round(P(nI, 2))), w: P(cw, 30 * e.h), g: Math.max(0, parseFloat(cg.value) || 0), H: kS.value === '3' ? 0 : P(cH, 20 * e.h), f: (C0 && C0.f) || 0, h: kS.value === '3' ? C0.h : [] });
        const fl = (bS.value === '1' ? 1 : bS.value === '2' ? 3 : 0) | (fr.checked ? 16 : 0), s = Math.min(5, Math.max(1, P(bF, 1.5))), f0 = b0 ? (b0.f & 2 ? 3 : b0.f & 1) | (b0.f & 16) : 0;
        if (!fl) { if (b0) r.bg = null; } else if (!b0 || fl !== f0 || Math.abs(s - b0.s) > 1e-6 || (bC.value !== 'KEEP' && +bC.value !== b0.c)) r.bg = Object.assign({}, bC.value === 'KEEP' ? b0 : {}, { f: fl, s }, bC.value === 'KEEP' ? {} : { c: +bC.value }); return r;
      };
      const save = () => {
        const M = ed.model(), r = opts(); if (!M.some((P) => P.ch.some((q) => q.c === undefined || q.c.trim()))) { if (!o.isNew) app.commit('MTEDIT', () => d.remove([e.id])); return; }
        if (o.isNew) { const put = () => ME.put(d, e, M, Object.assign({ force: true }, r)); if (o.done) { put(); o.done(e); } else app.commit('MTEXT', () => { put(); d.add(e); }); return; }
        const same = () => { const A = [], B = []; return ME.toS(M, ME.baseOf(e, d), null, A) === ME.toS(M0, ME.baseOf(e, d), null, B) && A.every((q, i) => q === B[i]); }; if (same() && !Object.keys(r).length) return; app.commit('MTEDIT', () => { d.touch(e); ME.put(d, e, M, r); }); this.refreshAll();
      };
      const box = $('#modal'), end = new MutationObserver(() => { if (sub) { if (el.isConnected && !box.classList.contains('hidden')) sub = false; return; } if (!el.isConnected || box.classList.contains('hidden')) { end.disconnect(); ed.free(); } }); let done = false, sub = false; // sub: hộp chọn trường đang mở đè lên
      const field = (n) => {
        const at = ed.fieldAt(n); let cur = null; if (at >= 0) { const q = ed.atom(at); if (!q || !q.f) return; cur = q.o || CAD.Field.choice(d, q.f); if (!cur || (/^%lu/.test(cur.fmt) && !CAD.Field.numOf(cur.fmt))) { app.print('Trường này chỉ giữ nguyên hoặc xoá được, chưa sửa được trong CADIQQ.', 'err'); return; } }
        sub = true; this.fieldDialog({ text: true, cur, done: (v) => { const c = { k: v.k, name: v.name, id: v.id, s: v.s, fmt: v.fmt }; ed.field(CAD.Field.look(d, c), c, at >= 0 ? at : null); } });
      };
      el.addEventListener('dblclick', (ev) => { const n = ev.target.closest && ev.target.closest('.fld'); if (n && el.contains(n)) { ev.preventDefault(); field(n); } });
      const close = this.modal(e.mt || o.isNew ? 'Soạn chữ nhiều dòng (MTEXT)' : 'Soạn chữ', body, [['Huỷ', () => { if (o.cancel) o.cancel(); }], ['OK', () => { if (!done) { done = true; save(); } }, true]]);
      ed = new ME.Editor(el, M0, e.h, colorOf, sync); end.observe(box, { attributes: true, childList: true, subtree: true });
      el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); if (!done) { done = true; save(); close(); } } }); setTimeout(() => { ed.select(0, o.isNew ? 0 : ME.size(M0)); sync(); }, 10); this._mtEd = ed; return ed;
    }
    /** Đóng bản vẽ có thay đổi chưa lưu */
    closeDialog(name, drop, save) {
      const body = h('div', {}, h('p', {}, `"${name}" có thay đổi chưa lưu. Lưu trước khi đóng?`));
      this.modal('Đóng bản vẽ', body, [['Huỷ'], ['Không lưu', () => { setTimeout(drop, 0); }], ['Lưu', () => { setTimeout(save, 0); }, true]]);
    }
    /** Gắn tham chiếu: tên, kiểu gắn, kiểu đường dẫn. cb({ name, path, ov }) */
    xattachDialog(o, cb) {
      const d = this.app.doc; const nm = h('input', { type: 'text', value: o.name });
      const ty = h('select', {}, h('option', { value: '0' }, 'Gắn (Attachment): hiện cả khi bản vẽ này được tham chiếu tiếp'), h('option', { value: '1' }, 'Chồng (Overlay): chỉ hiện trong bản vẽ này'));
      const paths = [...(o.rel ? [['Tương đối', o.rel]] : []), ...(o.full ? [['Đầy đủ', o.full]] : []), ['Chỉ tên tệp', CAD.Xref.fileOf(o.file)]];
      const pk = h('select', {}, ...paths.map(([t], i) => h('option', { value: String(i) }, t))), note = h('div', { class: 'muted', 'data-noi18n': true }, paths[0][1]); pk.onchange = () => { note.textContent = paths[+pk.value][1]; };
      const lab = (t, el) => h('label', { class: 'xrefRow' }, h('span', {}, t), el);
      const body = h('div', { class: 'xrefDlg' }, lab('Tên', nm), lab('Kiểu', ty), lab('Đường dẫn', pk), note, d.filePath || !o.full ? '' : h('p', { class: 'muted' }, 'Bản vẽ chưa lưu nên chưa dùng được đường dẫn tương đối.'));
      this.modal('Gắn bản vẽ tham chiếu', body, [['Huỷ'], ['Chèn', () => {
        const n = nm.value.trim(); if (!CAD.Commands.BNAME.test(n)) { this.app.print('Tên khối không hợp lệ.', 'err'); return false; }
        if (d.blocks[n.toUpperCase()]) { this.app.print(`Đã có khối "${n}". Hãy đặt tên khác.`, 'err'); return false; }
        const r = { name: n, path: paths[+pk.value][1], ov: ty.value === '1' }; setTimeout(() => cb(r), 0);
      }, true]]);
    }
    /** Bản vẽ tham chiếu không nạp được: nêu tên, đường dẫn và cách bổ sung */
    xrefDialog(rows) {
      const WHY = { miss: 'không tìm thấy tệp', net: 'nằm trên máy chủ khác, không tự mở', err: 'không đọc được tệp', cyc: 'tham chiếu vòng' };
      const body = h('div', {}, h('p', {}, 'Bản vẽ này dùng các bản vẽ tham chiếu ngoài (xref) chưa nạp được, nên phần nội dung đó không hiện:'),
        h('ul', { class: 'xrefList' }, ...rows.map((r) => h('li', {}, h('b', {}, r.name), ' — ', h('span', {}, WHY[r.st] || r.st), r.msg ? ` (${r.msg})` : '', h('div', { class: 'muted' }, r.path)))),
        h('p', {}, 'Cách khắc phục: chép các tệp này vào cùng thư mục với bản vẽ rồi dùng lệnh XREF, Reload; hoặc bấm "Chọn tệp…" để chỉ tới chúng.'));
      this.modal('Thiếu bản vẽ tham chiếu', body, [['Đóng'], ['Chọn tệp…', () => { setTimeout(() => this.app.pickXrefFiles(), 0); }, true]]);
    }
    /** Lưu đè lên file gốc có đối tượng chưa hỗ trợ: cb('as' | 'over'); đóng hộp thoại = huỷ */
    confirmDrop(name, list, cb) {
      const body = h('div', {}, h('p', {}, `File gốc "${name}" có các đối tượng CADIQQ chưa hỗ trợ nên đã bỏ qua khi mở: ${list}.`),
        h('p', {}, 'Lưu đè lên file này sẽ xoá chúng vĩnh viễn khỏi file. Nên lưu thành file khác để giữ file gốc.'));
      this.modal('Lưu đè sẽ mất đối tượng', body, [['Huỷ'], ['Vẫn lưu đè', () => { setTimeout(() => cb('over'), 0); }], ['Lưu thành file khác…', () => { setTimeout(() => cb('as'), 0); }, true]]);
    }
    /** Lưu thành: chọn phiên bản DXF */
    saveAsDialog(cur, cb, dwgOk) {
      let v = cur || 'R2018';
      const opt = (val, title, desc) => {
        const r = h('input', { type: 'radio', name: 'dxfver', value: val }); r.checked = v === val; r.onchange = () => { v = val; };
        return h('label', { class: 'verOpt' }, r, h('div', {}, h('b', {}, title), h('div', { class: 'muted' }, desc)));
      };
      const nL = this.app.doc.layouts.length;
      const body = h('div', { class: 'verDlg' },
        opt('R2018', 'AutoCAD 2018 DXF (AC1032) — khuyên dùng', 'Giữ bề dày nét, màu RGB, tất cả layout, HATCH/LWPOLYLINE/MTEXT/TOLERANCE gốc, chữ Unicode. Mở được bằng AutoCAD 2018+, BricsCAD, LibreCAD, DraftSight…'),
        ...[['R2013', '2013', 'AC1027', 'Cho AutoCAD 2013–2017 trở lên.'], ['R2010', '2010', 'AC1024', 'Cho AutoCAD 2010–2012 trở lên.'], ['R2007', '2007', 'AC1021', 'Cho AutoCAD 2007–2009 trở lên.'], ['R2004', '2004', 'AC1018', 'Cho AutoCAD 2004–2006 trở lên.'], ['R2000', '2000', 'AC1015', 'Cho AutoCAD 2000–2002 trở lên và phần mềm chỉ đọc DXF đời cũ. Màu RGB đổi sang màu gần nhất, không lưu độ trong suốt, gradient.']].map(([v2, y, ac, r]) => opt(v2, `AutoCAD ${y} DXF (${ac})`, r)),
        opt('R12', 'AutoCAD R12 DXF (AC1009) — tương thích cũ', 'Cho phần mềm/máy CNC cũ. Không lưu bề dày nét, màu RGB' + (nL > 1 ? `; chỉ lưu 1 trong ${nL} layout.` : '.')),
        opt('DWG:ACAD2018', 'AutoCAD 2018 DWG (AC1032)', 'Định dạng gốc của AutoCAD 2018 trở lên, ghi trực tiếp (không cần phần mềm ngoài).'),
        opt('DWG:ACAD2013', 'AutoCAD 2013 DWG (AC1027)', 'Ghi trực tiếp. Cho AutoCAD 2013–2017 trở lên.'),
        opt('DWG:ACAD2010', 'AutoCAD 2010 DWG (AC1024)', 'Ghi trực tiếp. Cho AutoCAD 2010–2012 trở lên.'),
        opt('DWG:ACAD2007', 'AutoCAD 2007 DWG (AC1021)', 'Ghi trực tiếp. Cho AutoCAD 2007–2009 trở lên.'),
        opt('DWG:ACAD2004', 'AutoCAD 2004 DWG (AC1018)', 'Ghi trực tiếp. Mở được bằng mọi AutoCAD từ 2004 trở lên, BricsCAD, ZWCAD, DraftSight…'),
        opt('DWG:ACAD2000', 'AutoCAD 2000 DWG (AC1015)', 'Ghi trực tiếp. Cho AutoCAD 2000–2002 và phần mềm chỉ đọc DWG đời cũ.'));
      void dwgOk; // (trước đây: 2010/2013 cần ODA File Converter)
      this.modal('Lưu thành — chọn định dạng', body, [['Huỷ'], ['Lưu', () => { cb(v); }, true]]);
    }
    /** Hỗ trợ DWG: tìm / tải & cài / chỉ đường dẫn ODA File Converter */
    odaDialog(opts = {}, onReady) {
      const app = this.app, N = window.cadNative;
      if (!N || !N.odaStatus) { app.print('Mở/lưu DWG chỉ có trong bản cài đặt CADIQQ (Windows/macOS/Linux).', 'err'); return; }
      const msg = h('div', { class: 'odaMsg' }); const stat = h('div', { class: 'odaStat' });
      const show = (st) => {
        stat.innerHTML = ''; stat.className = 'odaStat ' + (st.found ? 'ok' : 'no');
        stat.append(st.found ? `✔ Đã tìm thấy ODA File Converter: ${st.path}` : '✖ Chưa tìm thấy ODA File Converter trên máy này.');
      };
      const intro = opts.firstRun ? 'CADIQQ đọc/ghi DXF trực tiếp. Để mở và lưu file DWG (định dạng gốc của AutoCAD), CADIQQ dùng ODA File Converter — phần mềm miễn phí của Open Design Alliance, cài một lần.'
        : opts.save ? 'Để lưu file DWG, CADIQQ cần ODA File Converter (miễn phí, của Open Design Alliance).'
          : opts.file ? `Để mở "${opts.file}", CADIQQ cần ODA File Converter (miễn phí, của Open Design Alliance) để chuyển DWG sang DXF.`
            : 'CADIQQ dùng ODA File Converter (miễn phí, của Open Design Alliance) để mở và lưu file DWG.';
      const steps = h('ol', { class: 'odaSteps' },
        h('li', {}, 'Bấm "Tải & cài ODA": CADIQQ tải bộ cài từ trang chính thức opendesign.com (Windows) hoặc mở trang tải (macOS/Linux).'),
        h('li', {}, 'Trong trình cài của ODA, đồng ý điều khoản và cài như bình thường.'),
        h('li', {}, 'Quay lại đây bấm "Kiểm tra lại". Từ đó CADIQQ mở/lưu DWG tự động, ODA chạy ngầm.'));
      const note = h('div', { class: 'muted' }, 'ODA File Converter là phần mềm của Open Design Alliance, phát hành theo điều khoản của ODA; CADIQQ không đóng gói sẵn mà gọi bản bạn đã cài.');
      let busy = false;
      const bInstall = h('button', { class: 'btn primary' }, 'Tải & cài ODA (miễn phí)');
      const bLocate = h('button', { class: 'btn' }, 'Chỉ đường dẫn…');
      const bCheck = h('button', { class: 'btn' }, 'Kiểm tra lại');
      const bPage = h('button', { class: 'btn' }, 'Trang ODA');
      const done = (st) => { show(st); if (st.found) { msg.textContent = 'Sẵn sàng mở/lưu DWG.'; if (onReady) { close(); onReady(); } } };
      if (N.onOdaProgress && !this._odaProg) { this._odaProg = true; N.onOdaProgress((p) => { const m = document.querySelector('.odaMsg'); if (m) m.textContent = p.total ? `Đang tải… ${Math.round(p.got / p.total * 100)}%` : `Đang tải… ${(p.got / 1048576).toFixed(1)} MB`; }); }
      bInstall.addEventListener('click', async () => {
        if (busy) return; busy = true; msg.textContent = 'Đang tải bộ cài ODA File Converter…';
        try {
          const r = await N.odaInstall();
          msg.textContent = r.mode === 'installer' ? 'Đã mở trình cài ODA. Cài xong hãy bấm "Kiểm tra lại".'
            : 'Đã mở trang tải ODA File Converter trong trình duyệt. Tải bản cho hệ điều hành của bạn, cài xong bấm "Kiểm tra lại".' + (r.error ? ` (${r.error})` : '');
        } catch (e) { msg.textContent = 'Lỗi: ' + e.message; }
        busy = false;
      });
      bLocate.addEventListener('click', async () => done(await N.odaLocate()));
      bCheck.addEventListener('click', async () => done(await N.odaStatus()));
      bPage.addEventListener('click', () => N.odaPage());
      const body = h('div', { class: 'odaDlg' }, h('p', {}, intro), stat, steps, h('div', { class: 'odaBtns' }, bInstall, bCheck, bLocate, bPage), msg, note);
      const close = this.modal('Hỗ trợ DWG — ODA File Converter', body, [[opts.firstRun ? 'Để sau' : 'Đóng', null, true]]);
      N.odaStatus().then(show);
    }
    /** Nhấp đúp file .dxf/.dwg để mở bằng CADIQQ (Windows: chọn ứng dụng mặc định) */
    async assocDialog(pre) {
      const app = this.app, N = window.cadNative;
      if (!N || !N.assocStatus) { app.print('Chức năng này có trong bản cài đặt CADIQQ trên Windows.', 'err'); return; }
      const st = pre || await N.assocStatus();
      if (!st.supported) { app.print('macOS/Linux: nhấp phải file → Mở bằng (Open With) → CADIQQ 2D → luôn dùng ứng dụng này.'); return; }
      const rows = h('div', { class: 'assocRows' });
      for (const [ext, x] of Object.entries(st.exts)) rows.append(h('div', { class: 'assocRow ' + (x.ours ? 'ok' : 'no') }, h('b', {}, ext), ' ', x.ours ? '✔ Đang mở bằng CADIQQ 2D' : (x.prog ? `✖ Đang mở bằng ứng dụng khác (${x.prog})` : '✖ Chưa có ứng dụng mặc định')));
      const bSet = h('button', { class: 'btn primary' }, 'Mở cài đặt "Ứng dụng mặc định"');
      bSet.addEventListener('click', () => N.assocSettings());
      const body = h('div', { class: 'odaDlg' },
        h('p', {}, st.isDefault ? 'CADIQQ 2D đang là ứng dụng mặc định: nhấp đúp file DXF/DWG sẽ mở bằng CADIQQ.' : 'Windows không cho phần mềm tự giành quyền mở file khi máy đã có ứng dụng khác (AutoCAD, DWG TrueView…). Bạn chọn CADIQQ 2D một lần là xong:'),
        rows,
        h('ol', { class: 'odaSteps' },
          h('li', {}, 'Cách 1: bấm nút bên dưới → trong trang CADIQQ 2D, chọn CADIQQ 2D cho .dxf và .dwg.'),
          h('li', {}, 'Cách 2: nhấp phải một file .dxf (hoặc .dwg) → Open with (Mở bằng) → Choose another app → CADIQQ 2D → bấm Always (Luôn luôn).')),
        h('div', { class: 'odaBtns' }, bSet));
      this.modal('Mở file DXF/DWG bằng CADIQQ', body, [['Đóng', null, true]]);
    }
    /** Ủng hộ tác giả: QR ngân hàng / MoMo và link quốc tế, lấy từ CAD.DONATE (js/donate.js) */
    /** Ghi chú phát hành (GitHub Releases).
     *  opts: { from, to } — các bản sau `from` tới `to` (vừa cập nhật); { offer: trạng thái cập nhật, install() } — bản mới chưa cài;
     *  không có gì: 10 bản gần nhất. */
    async whatsNewDialog(opts = {}) {
      const N = window.cadNative, num = (v) => String(v || '').split('.').map((x) => parseInt(x, 10) || 0);
      const cmp = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
      const st = opts.offer || null, to = st ? st.version : opts.to, from = st ? st.cur : opts.from;
      const list = h('div', { class: 'relNotes', 'data-noi18n': '' }, h('p', { class: 'muted' }, CAD.I18N ? CAD.I18N.t('Đang tải ghi chú phát hành…') : 'Đang tải ghi chú phát hành…'));
      const body = h('div', {}, list);
      const title = st ? `Có bản mới v${to}` : to && from ? `Có gì mới trong v${to}` : 'Có gì mới';
      const btns = st && opts.install ? [['Để sau'], [st.mode === 'notify' ? 'Mở trang tải' : 'Tải và cài đặt', () => { opts.install(); }, true]] : [['Đóng', null, true]];
      this.modal(title, body, btns);
      let rel; try { rel = N && N.releaseNotes ? await N.releaseNotes() : await (await fetch('https://api.github.com/repos/ngnxuanhoa/cadiqq-2d/releases?per_page=30')).json().then((a) => a.filter((x) => !x.draft && !x.prerelease).map((x) => ({ v: String(x.tag_name || '').replace(/^v/, ''), date: x.published_at, body: String(x.body || ''), url: x.html_url }))); }
      catch (e) { rel = { error: String((e && e.message) || e) }; }
      list.innerHTML = '';
      const tr = (x) => (CAD.I18N ? CAD.I18N.t(x) : x);
      const link = h('a', { href: 'https://github.com/ngnxuanhoa/cadiqq-2d/releases', target: '_blank', rel: 'noopener' }, tr('Xem mọi bản trên GitHub'));
      if (!Array.isArray(rel)) { list.append(h('p', {}, tr('Không tải được ghi chú phát hành (cần kết nối mạng).')), h('p', {}, link)); return; }
      let show = rel.filter((r) => /^\d+\.\d+\.\d+$/.test(r.v));
      if (to) show = show.filter((r) => cmp(r.v, to) <= 0 && (!from || cmp(r.v, from) > 0));
      show = show.slice(0, to && from ? 20 : 10);
      if (!show.length) { list.append(h('p', {}, tr('Chưa có ghi chú cho bản này.')), h('p', {}, link)); return; }
      for (const r of show) {
        const d = r.date ? new Date(r.date) : null;
        list.append(h('h3', {}, 'v' + r.v + (d && !isNaN(d) ? ' — ' + d.toLocaleDateString(CAD.I18N && CAD.I18N.lang === 'en' ? 'en-GB' : 'vi-VN') : '')), this.mdLite(r.body));
      }
      list.append(h('p', {}, link));
    }
    /** Markdown tối giản cho ghi chú phát hành: đoạn, dòng "- " / "* " thành danh sách, **đậm**, `mã`, tiêu đề #. Chỉ dựng nút DOM (không innerHTML). */
    mdLite(src) {
      const box = h('div', { class: 'md' }); let ul = null, para = null;
      const inline = (el, text) => { for (const part of String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/)) { if (!part) continue; if (/^\*\*.+\*\*$/.test(part)) el.append(h('strong', {}, part.slice(2, -2))); else if (/^`.+`$/.test(part)) el.append(h('code', {}, part.slice(1, -1))); else el.append(document.createTextNode(part)); } return el; };
      for (const raw of String(src || '').replace(/\r/g, '').split('\n')) {
        const ln = raw.trim();
        if (!ln) { ul = null; para = null; continue; }
        let m;
        if ((m = /^[-*•]\s+(.*)$/.exec(ln))) { if (!ul) { ul = h('ul'); box.append(ul); } para = null; ul.append(inline(h('li'), m[1])); continue; }
        if ((m = /^#{1,6}\s+(.*)$/.exec(ln))) { ul = null; para = null; box.append(inline(h('h4'), m[1])); continue; }
        ul = null; if (!para) { para = h('p'); box.append(para); } else para.append(h('br'));
        inline(para, ln);
      }
      // Ghi chú một đoạn dài (như các bản đã phát hành): tách các câu thành danh sách cho dễ đọc
      if (box.children.length === 1 && box.firstChild.tagName === 'P' && !box.querySelector('br')) {
        const parts = box.textContent.split(/(?<=\.)\s+(?=[A-ZÀ-Ỹ0-9*])/u).filter(Boolean);
        if (parts.length > 2) { box.innerHTML = ''; const u = h('ul'); parts.forEach((x) => u.append(inline(h('li'), x))); box.append(u); }
      }
      return box;
    }
    donateDialog() {
      const D = CAD.DONATE || {}, b = D.bank || {}, m = D.momo || {};
      const links = (D.links || []).filter((l) => l && l.label && /^https?:\/\//.test(l.url || ''));
      const copyBtn = (text) => {
        const bt = h('button', { class: 'btn donCopy' }, 'Chép');
        bt.addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(text); bt.textContent = 'Đã chép ✔'; } catch (e) { bt.textContent = 'Không chép được'; }
          setTimeout(() => { bt.textContent = 'Chép'; }, 1500);
        });
        return bt;
      };
      const row = (label, value, copy) => value ? h('div', { class: 'donRow' }, h('span', { class: 'muted' }, label), h('b', {}, value), copy ? copyBtn(value) : '') : null;
      const card = (title, qr, rows) => {
        rows = rows.filter(Boolean); if (!qr && !rows.length) return null;
        return h('div', { class: 'donCard' }, h('div', { class: 'donTitle' }, title), qr ? h('img', { class: 'donQr', src: qr, alt: 'QR' }) : '', ...rows);
      };
      const cards = [
        card(b.title || 'Chuyển khoản ngân hàng', b.qr, (b.account || b.qr) ? [b.hint ? h('div', { class: 'muted donHint' }, b.hint) : null, row('Ngân hàng', b.bank), row('Số tài khoản', b.account, true), row('Chủ tài khoản', b.owner), row('Nội dung CK', b.note, true)] : []),
        card('Ví MoMo', m.qr, [row('Số điện thoại', m.phone, true), row('Chủ ví', m.owner)]),
      ].filter(Boolean);
      const body = h('div', { class: 'donDlg' },
        h('p', {}, 'CADIQQ 2D là phần mềm miễn phí. Nếu phần mềm giúp ích cho công việc của bạn, bạn có thể ủng hộ tác giả một ly cà phê để có thêm động lực phát triển. Cảm ơn bạn! ♥'));
      if (cards.length) body.append(h('div', { class: 'donCards' }, ...cards));
      if (links.length) body.append(h('div', { class: 'odaBtns' }, ...links.map((l) => h('a', { class: 'btn', href: l.url, target: '_blank', rel: 'noopener' }, l.label))));
      if (!cards.length && !links.length) body.append(h('div', { class: 'muted' }, 'Tác giả chưa thiết lập thông tin nhận ủng hộ.'));
      this.modal('Ủng hộ tác giả', body, [['Đóng', null, true]]);
    }
    isModalOpen() { return !$('#modal').classList.contains('hidden'); }

    /** QSELECT: pre = các đối tượng đang chọn (chọn trong số đó) | null */
    qselectDialog(pre) {
      const app = this.app, d = app.doc, Q = CAD.QSel, src = () => (sc.value === 'sel' ? pre : d.entities), sel = (...L) => h('select', { style: 'width:100%' }, ...L), lab = (t, el) => h('div', { class: 'field' }, h('label', {}, t), el);
      const sc = sel(h('option', { value: 'all' }, 'Toàn bộ bản vẽ'), ...(pre ? [h('option', { value: 'sel', selected: true }, 'Đối tượng đang chọn')] : [])), ty = sel(), pr = sel(), op = sel(...Object.entries(Q.OPS).map(([k, v]) => h('option', { value: k }, `${k}  ${CAD.t(v)}`))), val = h('input', { list: 'qsVals', 'data-noi18n': true }), dl = h('datalist', { id: 'qsVals', 'data-noi18n': true });
      const how = sel(h('option', { value: 'new' }, 'Tạo tập chọn mới'), h('option', { value: 'add' }, 'Thêm vào tập đang chọn')), info = h('div', { style: 'margin-top:8px;color:var(--muted)' }), ask = () => Q.run(d, src(), { type: ty.value, prop: pr.value, op: op.value, val: val.value });
      const count = () => { val.disabled = op.value === '*'; const L = ask(); info.textContent = L ? CAD.t(`Khớp ${L.length} đối tượng`) : CAD.t('Nhập giá trị cần so sánh.'); };
      const vals = () => { dl.replaceChildren(...Q.values(d, src(), ty.value, pr.value).map((v) => h('option', { value: v }))); count(); }, props = () => { const k = pr.value; pr.replaceChildren(...Object.entries(Q.props(ty.value)).map(([n, p]) => h('option', { value: n }, p[0]))); if ([...pr.options].some((o) => o.value === k)) pr.value = k; vals(); };
      const types = () => { const k = ty.value; ty.replaceChildren(h('option', { value: '' }, 'Nhiều loại'), ...Q.types(src()).map(([t, n]) => h('option', { value: t }, `${CAD.t(E.TYPE_NAMES[t] || t)} — ${n}`))); if ([...ty.options].some((o) => o.value === k)) ty.value = k; props(); };
      sc.addEventListener('change', types); ty.addEventListener('change', props); pr.addEventListener('change', () => { val.value = ''; vals(); }); op.addEventListener('change', count); val.addEventListener('input', count);
      this.modal('Chọn nhanh', h('div', { style: 'width:380px' }, lab('Áp dụng cho', sc), lab('Loại đối tượng', ty), lab('Thuộc tính', pr), lab('Phép so sánh', op), lab('Giá trị', val), dl, lab('Kết quả', how), info), [['Chọn', () => {
        const L = ask(); if (!L) return false; if (how.value === 'new') app.selection.clear(); for (const e of L) app.selection.add(e.id); app.onSelChange(); app.print(CAD.t(`Đã chọn ${L.length} đối tượng.`), 'ok'); return true;
      }, true], ['Huỷ', null]]); types();
    }
    /** FIND: tìm, thay chữ trong không gian đang mở */
    findDialog() {
      const app = this.app, d = app.doc, F = CAD.Find, V = CAD.Commands.vars, O = V.findO || (V.findO = {}), lab = (t, el) => h('div', { class: 'field' }, h('label', {}, t), el), inp = h('input', { value: V.findS || '', 'data-noi18n': true }), to = h('input', { value: V.findT || '', 'data-noi18n': true }), list = h('select', { size: 10, style: 'width:100%;height:190px;padding:3px', 'data-noi18n': true }), info = h('div', { style: 'margin:6px 0;color:var(--muted)' }); let H = [];
      const chk = (k, t) => { const c = h('input', { type: 'checkbox' }); c.checked = !!O[k]; c.addEventListener('change', () => { O[k] = c.checked; look(); }); return h('label', { class: 'chk' }, c, t); }, opt = () => Object.assign({}, O, { s: inp.value, to: to.value });
      const look = (at = 0) => { V.findS = inp.value; V.findT = to.value; H = F.all(d, d.entities, opt()); list.replaceChildren(...H.slice(0, 2000).map((x, i) => h('option', { value: String(i) }, x.text.replace(/\n/g, ' ⏎ ').slice(0, 120)))); info.textContent = inp.value ? CAD.t(`Tìm thấy ${H.reduce((a, x) => a + x.n, 0)} chỗ trong ${H.length} chữ.`) : ''; if (H.length) { list.selectedIndex = Math.min(at, list.options.length - 1); } };
      const show = () => { const x = H[list.selectedIndex]; if (!x) return; const b = E.bbox(x.e, d), m = Math.max(b.maxx - b.minx, b.maxy - b.miny) * 2; app.view.zoomBox({ minx: b.minx - m, miny: b.miny - m, maxx: b.maxx + m, maxy: b.maxy + m }); app.selection.clear(); app.selection.add(x.e.id); app.onSelChange(); };
      const put = (L) => { let n = 0; if (L.length) app.commit('FIND', () => { for (const x of L) n += F.put(d, x, opt()); }); app.print(n ? CAD.t(`Đã thay ${n} chỗ.`) : CAD.t('Không thay được: chữ nằm trên layer bị khoá hoặc không còn khớp.'), n ? 'ok' : 'err'); look(Math.max(0, list.selectedIndex)); return false; };
      let t = 0; inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(look, 120); }); list.addEventListener('change', show); list.addEventListener('dblclick', show);
      this.modal('Tìm và thay chữ', h('div', { style: 'width:460px' }, lab('Tìm', inp), lab('Thay bằng', to), h('div', { style: 'display:flex;gap:14px;flex-wrap:wrap;margin-top:6px' }, chk('cs', 'Phân biệt hoa thường'), chk('word', 'Cả từ'), chk('wild', 'Dùng * và ?')), info, list), [['Tới chỗ này', () => { show(); return false; }], ['Thay', () => put(H[list.selectedIndex] ? [H[list.selectedIndex]] : [])], ['Thay tất cả', () => put(H)], ['Đóng', null, true]]); look(); inp.select();
    }
    aciPicker(cb) {
      const grid = h('div', { class: 'aciGrid' });
      for (let i = 1; i < 256; i++) grid.append(h('span', { title: `ACI ${i}`, style: `background:${CAD.ACI[i]}`, onclick: () => { close(); cb(i); } }));
      const inp = h('input', { type: 'number', min: 1, max: 255, placeholder: 'Số màu 1-255' });
      const close = this.modal('Chọn màu (AutoCAD Color Index)', h('div', {}, grid, h('div', { class: 'chk' }, 'Hoặc nhập số: ', inp)), [['Huỷ'], ['OK', () => { const v = parseInt(inp.value, 10); if (v >= 1 && v <= 255) cb(v); }, true]]);
    }

    /** ATTDEF: hộp thoại định nghĩa thuộc tính → chạy lệnh để chọn điểm đặt */
    attdefDialog() {
      const app = this.app, V = CAD.Commands.vars;
      const tag = h('input', { type: 'text', placeholder: 'VD: SO_HIEU' }), prm = h('input', { type: 'text' }), dv = h('input', { type: 'text' });
      const ht = h('input', { type: 'number', step: 'any', min: 0, value: V.attH || app.doc.textH || 2.5 });
      const hid = h('input', { type: 'checkbox' }), cst = h('input', { type: 'checkbox' }), mlc = h('input', { type: 'checkbox' });
      const dvm = h('textarea', { rows: 3, style: 'width:100%;display:none;resize:vertical', 'data-noi18n': true });
      mlc.addEventListener('change', () => { if (mlc.checked) { dvm.value = dv.value; dv.style.display = 'none'; dvm.style.display = ''; } else { dv.value = dvm.value.split('\n').join(' '); dvm.style.display = 'none'; dv.style.display = ''; } });
      const f = (lbl, ...el) => h('div', { class: 'field' }, h('label', {}, lbl), ...el);
      const body = h('div', { style: 'min-width:360px' }, f('Tag', tag), f('Lời nhắc', prm), f('Giá trị mặc định', dv, dvm), f('Chiều cao chữ', ht),
        h('label', { class: 'chk' }, hid, ' Ẩn (không hiện trên bản vẽ)'), h('label', { class: 'chk' }, cst, ' Hằng số (không hỏi khi chèn)'), h('label', { class: 'chk' }, mlc, ' Nhiều dòng (điểm đặt là góc trên trái)'),
        h('div', { class: 'muted', style: 'margin-top:8px' }, 'Sau khi OK, chọn điểm đặt thuộc tính trên bản vẽ. Thuộc tính được đưa vào khối khi tạo khối (BLOCK) hoặc khi vẽ trong Block Editor (BEDIT).'));
      this.modal('Định nghĩa thuộc tính (ATTDEF)', body, [['Huỷ'], ['OK', () => {
        const t = tag.value.trim().toUpperCase().replace(/\s+/g, '_'); if (!t) { tag.focus(); return false; }
        const hv = parseFloat(ht.value) > 0 ? parseFloat(ht.value) : 2.5; V.attH = hv;
        V.attPending = { tag: t, prompt: prm.value.trim() || t, def: mlc.checked ? dvm.value.replace(/\r/g, '') : dv.value, h: hv, hidden: hid.checked, constant: cst.checked, ml: mlc.checked };
        setTimeout(() => app.runCommand('ATTDEF'), 0);
      }, true]]);
    }
    /** Menu chọn nhanh tại vị trí màn hình (toạ độ canvas) — dùng cho grip trạng thái hiển thị của khối động */
    pickMenu(x, y, items) {
      document.querySelectorAll('.pickMenu').forEach((m) => m.remove());
      const r = this.app.view.canvas.getBoundingClientRect(); const m = h('div', { class: 'pickMenu' });
      for (const it of items) { const b = h('div', { class: 'pmItem' + (it.on ? ' on' : ''), 'data-noi18n': true }, (it.on ? '✓ ' : '\u2003') + it.label); b.addEventListener('mousedown', (ev) => { ev.preventDefault(); ev.stopPropagation(); m.remove(); it.act(); }); m.append(b); }
      m.style.left = Math.round(r.left + x + 8) + 'px'; m.style.top = Math.round(r.top + y + 8) + 'px'; document.body.append(m);
      const close = (ev) => { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('mousedown', close, true); document.removeEventListener('keydown', esc, true); } };
      const esc = (ev) => { if (ev.key === 'Escape') { m.remove(); document.removeEventListener('mousedown', close, true); document.removeEventListener('keydown', esc, true); } };
      setTimeout(() => { document.addEventListener('mousedown', close, true); document.addEventListener('keydown', esc, true); }, 0);
      return m;
    }
    /** ATTEDIT / nhấp đúp: sửa giá trị thuộc tính của một tham chiếu khối */
    attEditDialog(e) {
      const app = this.app, d = app.doc, B = CAD.Blocks; const blk = d.blocks[String(e.name).toUpperCase()];
      const defs = B.attDefs(blk).filter((a) => !a.constant); if (!defs.length) return;
      const inputs = defs.map((a) => { const v = B.attValue(e, a); const i = B.isML(a, v) ? h('textarea', { rows: Math.min(8, Math.max(2, String(v).split('\n').length + 1)), style: 'width:100%;resize:vertical', 'data-noi18n': true }) : h('input', { type: 'text', 'data-noi18n': true }); i.value = v; return [a, i]; });
      const tbl = h('div', { style: 'min-width:380px' }, ...inputs.map(([a, i]) => h('div', { class: 'field' }, h('label', { title: a.tag, 'data-noi18n': true }, a.prompt || a.tag), i)));
      this.modal(`Sửa thuộc tính — ${e.name}`, tbl, [['Huỷ'], ['OK', () => {
        const vals = Object.assign(B.defaultAtts(blk), e.atts || {}); for (const [a, i] of inputs) vals[B.tagKey(a.tag)] = i.value.replace(/\r/g, '');
        app.commit('ATTEDIT', () => { e.atts = vals; }); app.print(`Đã cập nhật thuộc tính của khối "${e.name}".`);
      }, true]]);
    }
    /** BTABLE: bảng thuộc tính của khối đang sửa (cột: tham số, dòng: một bộ giá trị); dán được từ bảng tính */
    /** Trình quản lý tham số: bảng tên, biểu thức, giá trị, nhóm; lọc, chia theo nhóm hoặc loại; thêm tham số người dùng, xoá; kiểm ngay khi gõ */
    paramDialog() {
      const app = this.app, d = app.doc, C = CAD.Cons, cp = C.cpOf(d); if (!cp) return; const fm = (v) => (typeof v === 'number' ? G.fmt(v, 6) : String(v == null ? '' : v)), ed = !!d.edit;
      const V = this.parView || (this.parView = { q: '', f: '', by: '', shut: new Set() }); if (!cp.vars.length) V.q = V.f = ''; if (V.f === 'on' && !ed) V.f = ''; // cách xem giữ tới khi đóng phần mềm
      const O = C.offCons(d), dims = new Map((d.cons || []).concat(O ? O.cons : []).filter(C.isDim).map((c) => [c.n, c])), kind = (q) => { const c = dims.get(q.n); return c ? C.NAMES[c.k] : q.t === 'text' ? 'Chữ' : 'Người dùng'; };
      const rows = cp.vars.map((q) => { const x = q.x || fm(q.v); return Object.assign({ o: q.n, n: q.n, x, x0: x, k: kind(q), user: !dims.has(q.n), t: q.t, u: q.u, grp: q.grp || '' }, ed ? { on: q.id != null } : {}); });
      const box = h('div', { style: 'max-height:50vh;overflow:auto;min-width:min(760px,86vw)' }), msg = h('div', { class: 'muted', style: 'margin-top:8px;min-height:18px' }), cnt = h('span', { class: 'muted' }), names = h('datalist', { id: 'parGroups', 'data-noi18n': true }); let cells = new Map(), later = 0;
      const check = () => { const r = C.setParams(d, rows, true); msg.textContent = r.err ? CAD.t(r.err) + (r.at && r.at.n ? ` (${r.at.n})` : '') : ''; for (const [w, c] of cells) { const v = r.vals && r.vals.get(String(w.n).trim().toUpperCase()); c.textContent = v == null ? '—' : fm(v) + (w.t === 'ang' ? '°' : ''); } return r; };
      const groups = () => [...new Map(rows.map((w) => C.grpName(w.grp)).filter(Boolean).map((g) => [g.toUpperCase(), g])).values()].sort((x, y) => x.localeCompare(y, 'vi', { numeric: true }));
      const view = () => C.paramView(rows, { q: V.q, f: V.f, by: V.by, kind: (w) => CAD.t(w.k) });
      const draw = (to) => { // to: [dòng, cột] cần đặt con trỏ
        clearTimeout(later); later = 0; const act = document.activeElement; if (!to && act && act._par && box.contains(act)) to = [...act._par, act.selectionStart, act.selectionEnd];
        cells = new Map(); const nc = ed ? 7 : 6, t = h('table', { class: 'lt par' }, h('tr', {}, h('th', {}, 'Tên'), h('th', {}, 'Biểu thức'), h('th', {}, 'Giá trị'), h('th', {}, 'Loại'), h('th', {}, 'Nhóm'), ...(ed ? [h('th', {}, 'Hiện')] : []), h('th', {}, ''))); let n = 0, foc = null;
        const line = (w) => {
          const inp = (f, o) => { const x = h('input', Object.assign({ type: 'text', 'data-noi18n': true }, o)); x.value = w[f]; x._par = [w, f]; if (to && to[0] === w && to[1] === f) foc = x; x.addEventListener('input', () => { w[f] = x.value; check(); }); return x; }; const val = h('td', { 'data-noi18n': true }); cells.set(w, val);
          const on = h('input', { type: 'checkbox' }); on.checked = !!w.on; on.addEventListener('change', () => { w.on = on.checked; });
          const g = inp('grp', { list: 'parGroups', class: 'pgrp' }); g.addEventListener('change', () => { clearTimeout(later); later = setTimeout(() => { if (box.isConnected) draw(); }, 250); }); // chờ xong cú bấm chuột đã làm ô mất tiêu điểm rồi mới xếp lại
          t.append(h('tr', {}, h('td', {}, inp('n')), h('td', {}, inp('x')), val, h('td', {}, w.k), h('td', {}, g), ...(ed ? [h('td', {}, on)] : []), h('td', {}, h('button', { class: 'btn', title: w.u || w.o == null ? 'Xoá tham số' : 'Xoá tham số và ràng buộc kích thước của nó', onclick: () => { rows.splice(rows.indexOf(w), 1); draw(); } }, '×'))));
        };
        for (const g of view()) {
          n += g.rows.length; if (g.g != null) { const key = V.by + ':' + g.g.toUpperCase(); if (to && g.rows.includes(to[0])) V.shut.delete(key); const shut = V.shut.has(key); t.append(h('tr', { class: 'pgrp', onclick: () => { if (shut) V.shut.delete(key); else V.shut.add(key); draw(); } }, h('td', { colspan: nc }, h('span', { 'data-noi18n': true }, (shut ? '▸ ' : '▾ ') + (g.g || CAD.t('Chưa có nhóm')) + ` (${g.rows.length})`)))); if (shut) continue; }
          g.rows.forEach(line);
        }
        names.replaceChildren(...groups().map((g) => h('option', { value: g }))); cnt.textContent = n < rows.length ? CAD.t(`Hiện ${n} / ${rows.length} tham số`) : ''; setG.disabled = !n;
        box.replaceChildren(rows.length ? (n ? t : h('p', { class: 'muted' }, 'Không có tham số nào khớp bộ lọc.')) : h('p', { class: 'muted' }, 'Chưa có tham số. Đặt ràng buộc kích thước (DIMCONSTRAINT), đổi kích thước có sẵn (DCCONVERT) hoặc thêm tham số người dùng.')); if (CAD.I18N && CAD.I18N.apply) CAD.I18N.apply(box); check();
        if (foc) { foc.focus(); if (to.length > 2) foc.setSelectionRange(to[2], to[3]); else foc.select(); }
      };
      const find = h('input', { type: 'text', placeholder: 'Tìm tên, biểu thức, nhóm…', style: 'flex:1;min-width:140px' }); find.value = V.q; find.addEventListener('input', () => { V.q = find.value; refilter(); });
      const pick = (f, L) => { const s = h('select', {}, ...L.map(([v, l]) => h('option', { value: v }, l))); s.value = V[f]; s.addEventListener('change', () => { V[f] = s.value; refilter(); }); return s; };
      const fsel = pick('f', [['', 'Tất cả tham số'], ['dim', 'Tham số kích thước'], ['user', 'Tham số người dùng'], ['expr', 'Có biểu thức'], ['used', 'Được biểu thức khác dùng'], ...(ed ? [['on', 'Hiện ở tham chiếu']] : [])]), bsel = pick('by', [['', 'Không chia'], ['grp', 'Chia theo nhóm'], ['kind', 'Chia theo loại']]);
      const refilter = () => { for (const w of rows) delete w.fresh; draw(); };
      const setG = h('button', { class: 'btn', title: 'Đặt tên nhóm ở ô bên cạnh cho mọi dòng đang hiện (để trống: bỏ nhóm)', onclick: () => { const g = C.grpName(gin.value); for (const q of view()) if (q.g == null || !V.shut.has(V.by + ':' + q.g.toUpperCase())) for (const w of q.rows) w.grp = g; gin.value = ''; draw(); } }, 'Đặt nhóm cho các dòng đang hiện'), gin = h('input', { type: 'text', list: 'parGroups', placeholder: 'Tên nhóm', 'data-noi18n': true, style: 'width:130px' }); gin.placeholder = CAD.t('Tên nhóm');
      const add = h('button', { class: 'btn', onclick: () => { let i = 1; while (rows.some((w) => String(w.n).toUpperCase() === 'USER' + i)) i++; const w = Object.assign({ o: null, n: 'user' + i, x: '1', k: 'Người dùng', user: true, u: 1, grp: '', fresh: true }, ed ? { on: true } : {}); rows.push(w); draw([w, 'n']); } }, '+ Tham số người dùng');
      const row = (...L) => h('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:6px 0' }, ...L);
      const body = h('div', {}, row(find, fsel, bsel), box, names, row(add, h('span', { style: 'flex:1' }), cnt, gin, setG), h('div', { class: 'muted', style: 'margin-top:8px' }, 'Biểu thức dùng được tên tham số khác, + - * / ^ và các hàm như sin, sqrt. Ví dụ: Rong/2 + 5'), msg);
      const go = () => {
        if (app.doc !== d) return true; let r = check();
        if (r.err) { if (r.at && !cells.has(r.at)) { r.at.fresh = true; draw([r.at, 'x']); } return false; } // dòng sai đang bị lọc: đưa ra cho thấy
        app.commit('PARAMETERS', () => { r = C.setParams(d, rows); }); if (r.err) { msg.textContent = CAD.t(r.err); return false; } return true;
      };
      draw(); this.modal('Trình quản lý tham số', body, [['Huỷ'], ['Áp dụng', () => { if (go()) setTimeout(() => this.paramDialog(), 0); else return false; }], ['OK', go, true]]);
    }
    btableDialog(T0) {
      const app = this.app, d = app.doc, C = CAD.Cons, fm = (v) => (typeof v === 'number' ? String(+v.toPrecision(12)) : typeof v === 'boolean' ? v : String(v == null ? '' : v)); const cpT = () => C.cpOf(d), free = () => cpT().vars.filter((q) => !q.x || isFinite(+q.x));
      let cols = T0.cols.length ? T0.cols.slice() : free().filter((q) => q.id != null).map((q) => q.n), rows = T0.rows.map((r) => r.map(fm)); const B = CAD.Blocks, hb = { dyn: d.edit.dyn }, agc = () => B.agCols(hb.dyn), nmOf = (n) => B.colName(hb, n), agv = (n) => B.agColVal(Object.assign({ ents: [] }, hb), B.dynVals(Object.assign({ ents: [] }, hb), null), n);
      const cur = () => cols.map((n) => { if (B.isAgCol(n)) return fm(agv(n)); const q = cpT().vars.find((x) => x.n === n); return fm(q && q.v); }); if (!rows.length && cols.length) rows.push(cur());
      const box = h('div', { style: 'max-height:46vh;overflow:auto;min-width:min(520px,84vw)' }), msg = h('div', { class: 'muted', style: 'margin-top:8px;min-height:18px' }), must = h('input', { type: 'checkbox' }); must.checked = !T0.free;
      const paste = (ev, a, b) => { const t = (ev.clipboardData || window.clipboardData).getData('text'); if (!/[\t\n]/.test(t.trim())) return; ev.preventDefault(); t.replace(/\r/g, '').replace(/\n+$/, '').split('\n').forEach((l, i) => { const w = l.split('\t'); if (!rows[a + i]) rows[a + i] = cur(); w.forEach((v, j) => { if (b + j < cols.length) rows[a + i][b + j] = v.trim(); }); }); draw(); };
      const draw = () => {
        const add = h('select', { title: 'Thêm cột' }); add.append(h('option', { value: '' }, '+ Cột…')); for (const q of free()) if (!cols.includes(q.n)) add.append(h('option', { value: q.n, 'data-noi18n': true }, q.n)); for (const n of agc()) if (!cols.includes(n)) add.append(h('option', { value: n, 'data-noi18n': true }, nmOf(n))); add.append(h('option', { value: '\u0000' }, 'Cột chữ mới…'));
        add.addEventListener('change', () => { if (add.value !== '\u0000') { if (add.value) { cols.push(add.value); const v = cur()[cols.length - 1]; rows.forEach((r) => r.push(v)); if (!rows.length) rows.push(cur()); } draw(); return; } let n = 'Ten', i = 1; while (cpT().vars.some((q) => q.n.toUpperCase() === n.toUpperCase())) n = 'Ten' + i++; const er = C.addText(d, n, ''); if (er) { msg.textContent = CAD.t(er); return; } cols.unshift(n); rows.forEach((r) => r.unshift('')); draw(); });
        const t = h('table', { class: 'lt' }, h('tr', {}, h('th', {}, '#'), ...cols.map((n, j) => h('th', { 'data-noi18n': true }, nmOf(n) + (B.colKind(hb.dyn, n) === 'ang' ? ' (°) ' : ' '), h('button', { class: 'btn', title: 'Bỏ cột', onclick: () => { cols.splice(j, 1); rows.forEach((r) => r.splice(j, 1)); draw(); } }, '×'))), h('th', {}, add)));
        rows.forEach((r, i) => t.append(h('tr', {}, h('td', {}, String(i + 1)), ...cols.map((n, j) => { if (B.colKind(hb.dyn, n) === 'flip') { const s = h('select', {}, h('option', { value: '0' }, 'Không lật'), h('option', { value: '1' }, 'Lật')); s.value = B.flipCell(r[j]) ? '1' : '0'; r[j] = s.value === '1'; s.addEventListener('change', () => { r[j] = s.value === '1'; }); return h('td', {}, s); } if (['look', 'vis'].includes(B.colKind(hb.dyn, n))) { const L = n === B.VISCOL ? hb.dyn.vis.states.map((w) => ({ label: w.name })) : B.lookOf(hb.dyn, n).rows, s = h('select', { 'data-noi18n': true }); if (!L.some((w) => w.label === r[j])) s.append(h('option', { value: String(r[j] == null ? '' : r[j]) }, r[j] === 'Custom' || !r[j] ? '—' : r[j] + ' (?)')); for (const w of L) s.append(h('option', { value: w.label }, w.label)); s.value = String(r[j] == null ? '' : r[j]); s.addEventListener('change', () => { r[j] = s.value; }); return h('td', {}, s); } const x = h('input', { type: 'text', 'data-noi18n': true }); x.value = r[j] == null ? '' : r[j]; x.addEventListener('input', () => { r[j] = x.value; }); x.addEventListener('paste', (ev) => paste(ev, i, j)); return h('td', {}, x); }), h('td', {}, h('button', { class: 'btn', title: 'Bỏ dòng', onclick: () => { rows.splice(i, 1); draw(); } }, '×')))));
        box.replaceChildren(t, h('button', { class: 'btn', style: 'margin-top:6px', onclick: () => { rows.push(rows.length ? rows[rows.length - 1].slice() : cur()); draw(); } }, '+ Dòng'));
        if (CAD.I18N && CAD.I18N.apply) CAD.I18N.apply(box);
      };
      const body = h('div', {}, box, h('label', { style: 'display:block;margin-top:10px' }, must, ' ', h('span', {}, 'Tham chiếu phải khớp một dòng của bảng')), h('div', { class: 'muted' }, 'Dán được nhiều ô từ bảng tính (Excel).'), msg);
      const mk = () => { const t = Object.assign({}, T0, { cols, rows }); if (must.checked) delete t.free; else t.free = 1; return t; };
      const say = (r) => { msg.textContent = r.err ? CAD.t(r.err) : r.bad.length ? CAD.t(`Ràng buộc không giải được ở dòng: ${r.bad.join(', ')}.`) : CAD.t('Mọi dòng đều giải được.'); return !r.err && !r.bad.length; };
      draw(); this.modal('Bảng thuộc tính của khối', body, [['Kiểm tra', () => { say(C.checkTable(d, mk())); return false; }], ...(cpT().table ? [['Bỏ bảng', () => { app.commit('BTABLE', () => C.setTable(d, null)); app.print('Đã bỏ bảng thuộc tính.', 'ok'); }]] : []), ['Huỷ'], ['OK', () => { if (!say(C.checkTable(d, mk()))) return false; app.commit('BTABLE', () => C.setTable(d, mk())); app.print(CAD.t(`Bảng thuộc tính: ${rows.length} dòng.`), 'ok'); }, true]]);
    }
    /** Hộp chọn cách xử lý chữ dài hơn ô khung tên (nhớ cho lần sau) */
    tbFitSelect() {
      const V = CAD.Commands.vars, s = h('select', {}, h('option', { value: 's' }, 'Tự co chữ'), h('option', { value: 'w' }, 'Xuống dòng'), h('option', { value: 'n' }, 'Giữ nguyên')); s.value = CAD.Layout.TBT.mode();
      s.addEventListener('change', () => { V.tbFit = s.value; this.app.saveSettings(); }); return h('div', { class: 'field' }, h('label', {}, 'Chữ dài hơn ô'), s);
    }
    /** Nhấp đúp vào ô của khung tên: sửa chữ o, hoặc thêm chữ mới tại chỗ s (spot) */
    tbCellDialog(e, o, s) {
      const app = this.app, d = app.doc, X = CAD.Layout.TBT;
      const ta = h('textarea', { rows: Math.min(8, Math.max(2, String(o ? o.text : '').split('\n').length)), style: 'width:100%;resize:vertical', 'data-noi18n': true }); ta.value = o ? o.text : '';
      const ht = o ? null : h('input', { type: 'number', step: 'any', min: 0, value: String(+s.h.toFixed(3)) });
      const body = h('div', { style: 'width:min(460px,82vw)' }, h('div', { class: 'field' }, h('label', { 'data-noi18n': true }, (o ? o.label : s.label) || CAD.t('Nội dung')), ta), ht ? h('div', { class: 'field' }, h('label', {}, 'Cao chữ'), ht) : '', this.tbFitSelect(),
        h('div', { class: 'muted', style: 'margin-top:8px' }, 'Enter: xong. Shift+Enter: xuống dòng. Nội dung chỉ đổi ở khung tên này, layout khác giữ nguyên.'));
      const apply = () => {
        const v = ta.value.replace(/\r/g, '');
        if (o) { if (v !== o.text) app.commit('TBEDIT', () => X.set(d, e, [[o, v]])); else if (o.tag && X.mode() !== 'n') app.commit('TBEDIT', () => X.fit(d, e, [o.tag], X.mode())); } else if (v.trim()) { const hh = parseFloat(ht.value); app.commit('TBEDIT', () => X.add(d, e, s, v, hh > 0 ? hh : 0)); }
        this.refreshAll();
      };
      const close = this.modal(o ? 'Sửa chữ trong khung tên' : 'Thêm chữ vào ô khung tên', body, [['Mọi ô…', () => { setTimeout(() => this.tbDialog(e), 0); }], ['Huỷ'], ['OK', apply, true]]);
      ta.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); apply(); close(); } });
      setTimeout(() => { ta.focus(); ta.select(); }, 0);
    }
    /** TBEDIT: mọi chữ của khung tên trong một bảng */
    tbDialog(e) {
      const app = this.app, d = app.doc, X = CAD.Layout.TBT; const items = X.items(d, e);
      const rows = items.map((o) => {
        const ml = String(o.text).includes('\n'); const i = ml ? h('textarea', { rows: Math.min(6, String(o.text).split('\n').length), style: 'width:100%;resize:vertical', 'data-noi18n': true }) : h('input', { type: 'text', style: 'width:100%', 'data-noi18n': true }); i.value = o.text;
        const el = h('div', { class: 'field' }, h('label', { title: o.label, 'data-noi18n': true, style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, (o.tag ? '● ' : '') + o.label), i);
        return { o, i, el };
      });
      const find = h('input', { type: 'text', placeholder: CAD.t('Tìm chữ…'), style: 'width:100%;margin-bottom:8px' });
      find.addEventListener('input', () => { const k = find.value.trim().toLowerCase(); for (const r of rows) r.el.style.display = !k || (r.o.label + ' ' + r.i.value).toLowerCase().includes(k) ? '' : 'none'; });
      const apply = () => { const L = rows.filter((r) => r.i.value !== r.o.text).map((r) => [r.o, r.i.value]); if (L.length) { let n = 0; app.commit('TBEDIT', () => { n = X.set(d, e, L); }); app.print(`Đã sửa ${n} ô của khung tên.`, 'ok'); this.refreshAll(); } };
      const body = h('div', { style: 'width:min(600px,82vw)' }, h('div', { class: 'muted', style: 'margin-bottom:8px' }, 'Sửa chữ ở cột phải (● = ô đã sửa được riêng cho từng layout). Ô còn trống: bấm "Thêm chữ vào ô…", hoặc nhấp đúp thẳng vào ô trên bản vẽ.'),
        find, h('div', { style: 'max-height:52vh;overflow:auto' }, ...rows.map((r) => r.el)), this.tbFitSelect());
      this.modal('Nội dung khung tên', body, [['Huỷ'], ['Thêm chữ vào ô…', () => { apply(); setTimeout(() => { app.selection.clear(); app.selection.add(e.id); app.runCommand('-TBEDIT'); }, 0); }], ['OK', apply, true]]);
    }
    /** BATTMAN: quản lý thuộc tính của khối — thứ tự, tag, lời nhắc, mặc định, chế độ; áp dụng xong đồng bộ tham chiếu (ATTSYNC) */
    battmanDialog(name) {
      const app = this.app, d = app.doc, B = CAD.Blocks;
      const blocks = Object.values(d.blocks).filter((b) => b && !String(b.name).startsWith('*') && B.attDefs(b).length).sort((a, b) => String(a.name).localeCompare(String(b.name)));
      if (!blocks.length) return;
      let blk = (name && d.blocks[String(name).toUpperCase()]) || blocks[0], work = [], cur = 0;
      const bs = h('select', { 'data-noi18n': true }); blocks.forEach((b) => bs.append(h('option', { value: b.name.toUpperCase() }, b.name))); bs.value = blk.name.toUpperCase();
      const info = h('span', { class: 'muted' });
      const tb = h('table', { class: 'lt', style: 'min-width:560px' });
      const wrap = h('div', { style: 'max-height:34vh;overflow:auto;border:1px solid var(--line);margin:6px 0' }, tb);
      const ed = h('div', {});
      const sync = h('input', { type: 'checkbox', checked: true });
      const load = () => { work = B.attDefs(blk).map((a) => Object.assign(E.clone(a), { _old: B.tagKey(a.tag) })); cur = 0; info.textContent = CAD.t(`${B.insertsOf(d, blk.name).length} tham chiếu`); draw(); };
      const modes = (a) => [a.hidden ? 'I' : '', a.constant ? 'C' : '', a.ml ? 'M' : ''].join('') || '—';
      const draw = () => {
        tb.innerHTML = ''; tb.append(h('tr', {}, ...['Tag', 'Lời nhắc', 'Mặc định', 'Chế độ'].map((x) => h('th', {}, x))));
        work.forEach((a, i) => { const r = h('tr', { class: i === cur ? 'cur' : '', style: 'cursor:pointer' }, h('td', { 'data-noi18n': true }, a.tag), h('td', { 'data-noi18n': true }, a.prompt || ''), h('td', { 'data-noi18n': true }, B.mlOut(a.def || '')), h('td', { 'data-noi18n': true }, modes(a))); r.addEventListener('click', () => { cur = i; draw(); }); tb.append(r); });
        editor();
      };
      const editor = () => {
        ed.innerHTML = ''; const a = work[cur]; if (!a) return;
        const inp = (v, on) => { const i = h('input', { type: 'text', 'data-noi18n': true }); i.value = v; i.addEventListener('input', () => { on(i.value); drawRows(); }); return i; };
        const tag = inp(a.tag, (v) => { a.tag = v.trim().toUpperCase().replace(/\s+/g, '_'); });
        const prm = inp(a.prompt || '', (v) => { a.prompt = v; });
        const dv = a.ml ? h('textarea', { rows: 3, style: 'width:100%;resize:vertical', 'data-noi18n': true }) : h('input', { type: 'text', 'data-noi18n': true });
        dv.value = a.def || ''; dv.addEventListener('input', () => { a.def = dv.value.replace(/\r/g, ''); drawRows(); });
        const ht = h('input', { type: 'number', step: 'any', min: 0, value: a.h || 2.5 }); ht.addEventListener('change', () => { const v = parseFloat(ht.value); if (v > 0) a.h = v; });
        const chk = (lbl, k, after) => { const c = h('input', { type: 'checkbox' }); c.checked = !!a[k]; c.addEventListener('change', () => { if (c.checked) a[k] = true; else delete a[k]; if (after) after(); drawRows(); }); return h('label', { class: 'chk', style: 'margin-right:12px' }, c, ' ' + CAD.t(lbl)); };
        const f = (lbl, el) => h('div', { class: 'field' }, h('label', {}, lbl), el);
        ed.append(f('Tag', tag), f('Lời nhắc', prm), f('Giá trị mặc định', dv), f('Chiều cao chữ', ht),
          h('div', {}, chk('Ẩn', 'hidden'), chk('Hằng số', 'constant'), chk('Nhiều dòng', 'ml', () => { if (a.ml) { a.va = 3; } else { a.def = String(a.def || '').split('\n').join(' '); if (a.va === 3) a.va = 0; } editor(); })));
      };
      const drawRows = () => { const rows = tb.querySelectorAll('tr'); work.forEach((a, i) => { const r = rows[i + 1]; if (!r) return; r.children[0].textContent = a.tag; r.children[1].textContent = a.prompt || ''; r.children[2].textContent = B.mlOut(a.def || ''); r.children[3].textContent = modes(a); }); };
      const move = (k) => { const j = cur + k; if (j < 0 || j >= work.length) return; const t = work[cur]; work[cur] = work[j]; work[j] = t; cur = j; draw(); };
      const del = () => { if (!work.length) return; work.splice(cur, 1); cur = Math.max(0, Math.min(cur, work.length - 1)); draw(); };
      const apply = () => {
        const tags = work.map((a) => B.tagKey(a.tag)); if (tags.some((t) => !t)) { app.print('Tag thuộc tính không được để trống.', 'err'); return false; }
        if (new Set(tags).size !== tags.length) { app.print('Có tag thuộc tính trùng nhau.', 'err'); return false; }
        const rename = {}; for (const a of work) if (a._old !== B.tagKey(a.tag)) rename[a._old] = B.tagKey(a.tag);
        const defs = work.map((a) => { const c = E.clone(a); delete c._old; return c; });
        app.commit('BATTMAN', () => {
          const out = []; let k = 0; for (const x of blk.ents) { if (x.type !== 'attdef') out.push(x); else if (k < defs.length) out.push(defs[k++]); } while (k < defs.length) out.push(defs[k++]);
          blk.ents = B.ensureKeys(out);
          if (sync.checked) B.attSync(d, blk.name, rename);
          else { for (const e of B.insertsOf(d, blk.name)) if (e.atts) for (const [o, n] of Object.entries(rename)) if (o in e.atts && !(n in e.atts)) { e.atts[n] = e.atts[o]; delete e.atts[o]; } d.blockVer = (d.blockVer || 0) + 1; }
        });
        app.print(CAD.t(`BATTMAN: đã cập nhật ${defs.length} thuộc tính của khối "${blk.name}"`) + (sync.checked ? CAD.t(' và đồng bộ các tham chiếu.') : '.'), 'ok');
        work.forEach((a) => { a._old = B.tagKey(a.tag); }); return true;
      };
      bs.addEventListener('change', () => { blk = d.blocks[bs.value]; load(); });
      const btn = (t, fn) => h('button', { class: 'btn', onclick: fn }, t);
      const body = h('div', { style: 'min-width:600px' },
        h('div', { style: 'display:flex;gap:8px;align-items:center' }, h('span', {}, 'Khối:'), bs, info),
        wrap, h('div', { style: 'display:flex;gap:6px;margin-bottom:8px' }, btn('▲ Lên', () => move(-1)), btn('▼ Xuống', () => move(1)), btn('Xoá', del)),
        ed, h('label', { class: 'chk', style: 'margin-top:8px' }, sync, ' Đồng bộ các tham chiếu (ATTSYNC) khi áp dụng'));
      load();
      this.modal('Quản lý thuộc tính khối (BATTMAN)', body, [['Huỷ'], ['Áp dụng', () => { apply(); return false; }], ['OK', () => apply(), true]]);
    }
    /** Thanh trạng thái khi đang sửa khối (BEDIT / REFEDIT): tên khối, trạng thái hiển thị, Lưu / Huỷ */
    refreshEditBar() {
      const app = this.app, d = app.doc, ed = d.edit; let bar = $('#editBar');
      if (!ed) { if (bar) bar.remove(); return; }
      if (!bar) { bar = h('div', { id: 'editBar', style: 'position:absolute;top:8px;left:50%;transform:translateX(-50%);z-index:5;display:flex;gap:8px;align-items:center;padding:6px 10px;background:var(--sel);border:1px solid var(--accent);border-radius:6px;font-size:12px;white-space:nowrap;box-shadow:0 4px 16px rgba(0,0,0,.4)' }); $('#canvasWrap').append(bar); }
      const D = CAD.Blocks.editDyn(d), tb = !!(D && D.cp && D.cp.table), vs = D && D.vis && D.vis.states && D.vis.states.length ? D.vis.states : null;
      const sig = JSON.stringify([ed.kind, ed.name, ed.vis, tb, vs && vs.map((s) => s.name), CAD.I18N ? CAD.I18N.lang : '']);
      if (bar.dataset.sig === sig) return; bar.dataset.sig = sig; bar.innerHTML = '';
      const close = ed.kind === 'BEDIT' ? 'BCLOSE' : 'REFCLOSE';
      bar.append(h('b', {}, ed.kind === 'BEDIT' ? 'Block Editor:' : 'Sửa tại chỗ:'), h('span', { 'data-noi18n': true }, ed.name));
      const st = CAD.Blocks.editVis(d);
      if (vs) {
        const sv = h('select', { 'data-noi18n': true, title: 'Trạng thái hiển thị' }); if (ed.kind === 'REFEDIT') sv.append(h('option', { value: '' }, CAD.t('(hiện mọi đối tượng)'))); vs.forEach((s) => sv.append(h('option', { value: s.name }, s.name))); sv.value = st ? st.name : '';
        sv.addEventListener('change', () => { app.commit('BVSTATE', () => { d.edit.vis = sv.value || null; }); app.focusCanvas(); });
        bar.append(h('span', {}, 'Trạng thái:'), sv);
      }
      if (tb) bar.append(h('button', { class: 'btn', title: 'Bảng thuộc tính của khối', onclick: () => { app.runCommand('BTABLE'); } }, 'Bảng thuộc tính của khối'));
      bar.append(h('button', { class: 'btn primary', onclick: () => { app.runScript(close + ' S'); app.focusCanvas(); } }, 'Lưu & đóng'),
        h('button', { class: 'btn', onclick: () => { app.runScript(close + ' D'); app.focusCanvas(); } }, 'Huỷ thay đổi'));
    }

    /** Thư viện khối: khối trong bản vẽ + ký hiệu chuyên ngành, có hình xem trước */
    blockDialog() {
      const app = this.app, d = app.doc;
      const preview = (ents) => {
        let b = G.bboxEmpty(); const pls = [];
        for (const e of ents) for (const pl of E.tess(e, d)) { pls.push(pl); for (const p of pl) G.bboxAdd(b, p); }
        if (!G.bboxValid(b)) return '';
        const W = Math.max(b.maxx - b.minx, b.maxy - b.miny) || 1; const pad = W * 0.08;
        const pts = (pl) => pl.map((p) => `${G.fmt(p.x - b.minx + pad, 3)},${G.fmt(b.maxy - p.y + pad, 3)}`).join(' ');
        return `<svg viewBox="0 0 ${G.fmt(b.maxx - b.minx + 2 * pad, 3)} ${G.fmt(b.maxy - b.miny + 2 * pad, 3)}" width="64" height="64" style="background:var(--field);border-radius:4px">${pls.map((pl) => `<polyline points="${pts(pl)}" fill="none" style="stroke:var(--text)" stroke-width="${G.fmt(W / 60, 4)}"/>`).join('')}</svg>`;
      };
      const grid = h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px;max-height:62vh;overflow:auto;min-width:640px' });
      const T = (s) => (CAD.I18N ? CAD.I18N.t(s) : s);
      const libEnts = (v) => (v.dyn ? CAD.Blocks.dynEnts(v, { dyn: {} }) : v.ents); // khối động: xem trước trạng thái hiển thị đầu tiên
      const card = (name, desc, ents) => {
        const c = h('div', { class: 'blkCard', title: 'Nhấp để chèn ' + name, html: preview(ents) + `<b>${esc(name)}</b><small>${esc(desc)}</small>` });
        c.dataset.q = (name + ' ' + desc + ' ' + T(desc)).toLowerCase();
        c.addEventListener('click', () => { close(); app.runCommand('INSERT'); app.submit(name); app.focusCanvas(); });
        return c;
      };
      const own = Object.values(d.blocks).filter((b) => !b.name.startsWith('*') && !CAD.Xref.isDep(d, b.name));
      if (own.length) { grid.append(h('div', { class: 'blkGroup' }, 'Khối trong bản vẽ')); own.forEach((b) => grid.append(card(b.name, `${b.ents.length} đối tượng`, libEnts(b)))); }
      const groups = {};
      for (const [k, v] of Object.entries(CAD.Blocks.LIBRARY)) (groups[v.group] = groups[v.group] || []).push([k, v]);
      for (const [g, list] of Object.entries(groups)) { grid.append(h('div', { class: 'blkGroup' }, 'Thư viện ' + g)); list.forEach(([k, v]) => grid.append(card(k, v.d, libEnts(v)))); }
      // Tìm nhanh theo tên / mô tả; chọn nhóm
      const q = h('input', { type: 'search', placeholder: 'Tìm ký hiệu (tên, mô tả, ví dụ: M12, 6205, cửa 900)…', style: 'flex:1' });
      const gs = h('select'); gs.append(h('option', { value: '' }, 'Mọi nhóm')); if (own.length) gs.append(h('option', { value: '*own' }, 'Khối trong bản vẽ'));
      Object.keys(groups).forEach((g) => gs.append(h('option', { value: g }, g)));
      const filter = () => {
        const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean); let grp = null, shown = 0, hdr = null;
        const flush = () => { if (hdr) hdr.style.display = shown ? '' : 'none'; };
        for (const el of grid.children) {
          if (el.classList.contains('blkGroup')) { flush(); hdr = el; shown = 0; grp = el.dataset.g; continue; }
          const ok = (!gs.value || gs.value === grp) && words.every((w) => el.dataset.q.includes(w));
          el.style.display = ok ? '' : 'none'; if (ok) shown++;
        }
        flush();
      };
      { let g = null; for (const el of grid.children) { if (el.classList.contains('blkGroup')) g = el.textContent === 'Khối trong bản vẽ' || el.textContent === T('Khối trong bản vẽ') ? '*own' : Object.keys(groups).find((x) => el.textContent === 'Thư viện ' + x || el.textContent === T('Thư viện ' + x)); if (g) el.dataset.g = g; } }
      q.addEventListener('input', filter); gs.addEventListener('change', filter);
      const wrap = h('div', {}, h('div', { style: 'display:flex;gap:8px;margin-bottom:8px' }, q, gs, h('button', { class: 'btn', onclick: () => { close(); app.pickXrefAttach(true); } }, 'Chèn từ tệp…')), grid);
      const close = this.modal('Thư viện khối & ký hiệu', wrap);
      setTimeout(() => q.focus(), 0);
    }

    /** Hình học (lines/arcs/arrows/texts) → SVG xem trước */
    geomSvg(g, w = 360, hgt = 90) {
      const b = G.bboxEmpty();
      g.lines.forEach((l) => l.forEach((p) => G.bboxAdd(b, p))); g.arcs.forEach((a) => { G.bboxAdd(b, { x: a.c.x - a.r, y: a.c.y - a.r }); G.bboxAdd(b, { x: a.c.x + a.r, y: a.c.y + a.r }); });
      if (!G.bboxValid(b)) return '';
      const W = b.maxx - b.minx, H = b.maxy - b.miny, pad = Math.max(W, H) * 0.06;
      const X = (p) => G.fmt(p.x - b.minx + pad, 3), Y = (p) => G.fmt(b.maxy - p.y + pad, 3); const sw = G.fmt(Math.max(W, H) / 250, 4);
      const parts = [];
      g.lines.forEach(([a, c]) => parts.push(`<line x1="${X(a)}" y1="${Y(a)}" x2="${X(c)}" y2="${Y(c)}"/>`));
      g.arcs.forEach((a) => parts.push(`<polyline fill="none" points="${E.arcPts(a.c, a.r, a.a1, a.a2).map((p) => X(p) + ',' + Y(p)).join(' ')}"/>`));
      g.arrows.forEach((a) => { if (a.dot) parts.push(`<circle fill="currentColor" cx="${X(a.c)}" cy="${Y(a.c)}" r="${G.fmt(a.r, 4)}"/>`); else parts.push(`<polygon fill="currentColor" points="${a.pts.map((p) => X(p) + ',' + Y(p)).join(' ')}"/>`); });
      g.texts.forEach((t) => parts.push(`<text x="${X(t.p)}" y="${Y(t.p)}" font-size="${G.fmt(t.h * 1.35, 3)}" font-family="Arial" fill="currentColor" stroke="none" text-anchor="${['start', 'middle', 'end'][t.ha || 0]}" dominant-baseline="${t.va === 2 ? 'central' : 'alphabetic'}">${esc(t.s)}</text>`));
      return `<svg viewBox="0 0 ${G.fmt(W + 2 * pad, 3)} ${G.fmt(H + 2 * pad, 3)}" width="${w}" height="${hgt}" preserveAspectRatio="xMinYMid meet" style="color:var(--ink);stroke:var(--ink);stroke-width:${sw}">${parts.join('')}</svg>`;
    }

    /** Hộp thoại khung dung sai hình học (GD&T) — tạo mới hoặc sửa đối tượng fcf */
    /** target: khung có sẵn để sửa; cb(rows): nơi khác (LEADER) nhận kết quả */
    tolDialog(target, cb) {
      const app = this.app; const T = CAD.Tol;
      const rows = target ? target.rows.map((r) => Object.assign({}, r, { datums: r.datums.slice() })) : [{ sym: 'position', dia: true, tol: '0.05', mod: '', datums: ['A', 'B', ''] }];
      const wrap = h('div', { style: 'min-width:680px' }); const prev = h('div', { class: 'tolPrev' });
      const draw = () => {
        wrap.innerHTML = '';
        const tbl = h('table', { class: 'tolTbl' }, h('tr', {}, ...['Đặc tính', 'Ø', 'Dung sai', 'Vật liệu', 'Chuẩn 1', 'Chuẩn 2', 'Chuẩn 3', ''].map((x) => h('th', {}, x))));
        rows.forEach((r, i) => {
          const sym = h('select'); let grp = null, last = '';
          for (const [k, v] of Object.entries(T.GDT)) { if (v.kind !== last) { grp = h('optgroup', { label: v.kind }); sym.append(grp); last = v.kind; } grp.append(h('option', { value: k }, v.n)); }
          sym.value = r.sym; sym.addEventListener('change', () => { r.sym = sym.value; if (!T.GDT[r.sym].datum) r.datums = ['', '', '']; draw(); });
          const dia = h('input', { type: 'checkbox' }); dia.checked = !!r.dia; dia.addEventListener('change', () => { r.dia = dia.checked; upd(); });
          const tol = h('input', { type: 'text', value: r.tol, style: 'width:70px' }); tol.addEventListener('input', () => { r.tol = tol.value.trim(); upd(); });
          const mod = h('select'); for (const [k, v] of Object.entries(T.MODS)) mod.append(h('option', { value: k }, v)); mod.value = r.mod || ''; mod.addEventListener('change', () => { r.mod = mod.value; upd(); });
          const ds = [0, 1, 2].map((k) => { const x = h('input', { type: 'text', value: (r.datums || [])[k] || '', style: 'width:44px;text-transform:uppercase', disabled: !T.GDT[r.sym].datum }); x.addEventListener('input', () => { r.datums[k] = x.value.trim().toUpperCase(); upd(); }); return x; });
          const del = h('button', { class: 'btn', title: 'Xoá hàng', disabled: rows.length < 2, onclick: () => { rows.splice(i, 1); draw(); } }, '×');
          tbl.append(h('tr', {}, h('td', {}, sym), h('td', {}, dia), h('td', {}, tol), h('td', {}, mod), ...ds.map((x) => h('td', {}, x)), h('td', {}, del)));
        });
        const add = h('button', { class: 'btn', disabled: rows.length >= 2, onclick: () => { rows.push({ sym: 'flatness', dia: false, tol: '0.01', mod: '', datums: ['', '', ''] }); draw(); } }, '+ Thêm hàng (khung kép)');
        wrap.append(tbl, h('div', { style: 'margin:8px 0' }, add), h('div', { class: 'cat' }, 'Xem trước'), prev);
        upd();
      };
      const clean = () => rows.map((r) => ({ sym: r.sym, dia: !!r.dia && r.sym !== 'flatness', tol: r.tol, mod: r.mod || '', datums: T.GDT[r.sym].datum ? (r.datums || []).filter(Boolean) : [] }));
      const upd = () => { prev.innerHTML = this.geomSvg(T.fcfGeom({ p: { x: 0, y: 0 }, rot: 0, h: 2.5, rows: clean() }), 640, 40 + 40 * rows.length); };
      draw();
      this.modal(target ? 'Sửa khung dung sai hình học' : 'Dung sai hình học — GD&T (ISO 1101 / ASME Y14.5)', wrap, [['Huỷ'], [target ? 'Cập nhật' : 'Đặt vào bản vẽ', () => {
        const rs = clean(); if (rs.some((r) => !r.tol)) { app.print('Hãy nhập giá trị dung sai cho mọi hàng.', 'err'); return false; }
        if (target) app.commit('TOLERANCE', () => { target.rows = rs; });
        else if (cb) cb(rs); else { CAD.Commands.vars.pendingFcf = rs; app.runCommand('TOLERANCE'); }
        return true;
      }, true]]);
    }

    /** Bảng tra dung sai & lắp ghép ISO 286 với sơ đồ miền dung sai */
    fitDialog() {
      const app = this.app, I = CAD.ISO286;
      const sel = [...app.selection].map((id) => app.doc.get(id)).filter((e) => e && e.type === 'dim' && e.dt !== 'angular');
      const st = { D: sel.length ? +G.fmt(E.dimValue(sel[0]), 3) : 25, hole: 'H7', shaft: 'g6' };
      const Din = h('input', { type: 'number', step: 'any', min: 0.1, max: 3150, value: st.D, style: 'width:90px' });
      const hs = h('select'); I.HOLE_CLASSES.forEach((c) => hs.append(h('option', { value: c }, c))); hs.value = st.hole;
      const ss = h('select'); I.SHAFT_CLASSES.forEach((c) => ss.append(h('option', { value: c }, c))); ss.value = st.shaft;
      const common = h('select'); common.append(h('option', { value: '' }, '— Lắp ghép thông dụng —')); I.COMMON_FITS.forEach(([f, d]) => common.append(h('option', { value: f }, `${f}  ${d}`)));
      const res = h('div'); const dia = h('div', { class: 'fitDia' });
      const um = (v) => (v > 0 ? '+' : '') + G.fmt(v, 1);
      const upd = () => {
        st.D = parseFloat(Din.value); st.hole = hs.value; st.shaft = ss.value;
        const f = I.fit(st.hole + '/' + st.shaft, st.D);
        if (!f) { res.innerHTML = '<p class="err">Ngoài phạm vi bảng ISO 286 (0 &lt; D ≤ 3150 mm) hoặc miền không định nghĩa ở cỡ này (a, b, c, v…zc chỉ đến 500 mm).</p>'; dia.innerHTML = ''; return; }
        const lim = (d) => `${G.fmt(st.D + d.lo / 1000, 4)} … ${G.fmt(st.D + d.up / 1000, 4)}`;
        const cl = (v) => (v >= 0 ? `độ hở ${G.fmt(v, 1)} µm` : `độ dôi ${G.fmt(-v, 1)} µm`);
        res.innerHTML = `<table class="tolTbl fitTbl"><tr><th></th><th>Sai lệch trên</th><th>Sai lệch dưới</th><th>Dung sai IT</th><th>Kích thước giới hạn (mm)</th></tr>
          <tr><td>Lỗ Ø${st.D} ${st.hole}</td><td>ES ${um(f.hole.up)} µm</td><td>EI ${um(f.hole.lo)} µm</td><td>${f.hole.it} µm</td><td>${lim(f.hole)}</td></tr>
          <tr><td>Trục Ø${st.D} ${st.shaft}</td><td>es ${um(f.shaft.up)} µm</td><td>ei ${um(f.shaft.lo)} µm</td><td>${f.shaft.it} µm</td><td>${lim(f.shaft)}</td></tr></table>
          <p class="fitType ${f.type}"><b>${f.typeName}</b> — lớn nhất: ${cl(f.maxClearance)}; nhỏ nhất: ${cl(f.minClearance)}; dung sai lắp ghép ${G.fmt(f.hole.it + f.shaft.it, 1)} µm</p>`;
        // Sơ đồ miền dung sai
        const vals = [f.hole.up, f.hole.lo, f.shaft.up, f.shaft.lo, 0]; const mx = Math.max(...vals), mn = Math.min(...vals); const span = Math.max(mx - mn, 1);
        const Y = (v) => 20 + (mx - v) / span * 150;
        const box = (x, d, col, lbl) => `<rect x="${x}" y="${Y(d.up)}" width="90" height="${Math.max(Y(d.lo) - Y(d.up), 1)}" fill="${col}" fill-opacity=".35" stroke="${col}"/><text x="${x + 45}" y="${Y(d.up) - 5}" text-anchor="middle">${lbl}</text><text x="${x + 96}" y="${Y(d.up) + 4}">${um(d.up)}</text><text x="${x + 96}" y="${Y(d.lo) + 4}">${um(d.lo)}</text>`;
        dia.innerHTML = `<svg width="420" height="190" style="font:11px Arial;fill:var(--text)"><line x1="10" x2="410" y1="${Y(0)}" y2="${Y(0)}" style="stroke:var(--yel)" stroke-dasharray="5 3"/><text x="12" y="${Y(0) - 4}" style="fill:var(--yel)">0 (Ø${st.D})</text>${box(90, f.hole, '#4da3ff', 'Lỗ ' + st.hole)}${box(250, f.shaft, '#ff7b5a', 'Trục ' + st.shaft)}</svg>`;
      };
      [Din, hs, ss].forEach((x) => x.addEventListener('input', upd));
      common.addEventListener('change', () => { if (!common.value) return; const [a, b] = common.value.split('/'); hs.value = a; ss.value = b; upd(); });
      const assign = (code) => {
        if (!sel.length) { app.print('Chọn trước các kích thước rồi mở bảng tra để gán.', 'err'); return false; }
        app.commit('DIMTOL', () => { for (const e of sel) e.tol = { mode: 'fit', fit: code, showDev: !code.includes('/') }; });
        app.print(`Đã gán ${code} cho ${sel.length} kích thước.`); return true;
      };
      const body = h('div', { style: 'min-width:560px' },
        h('div', { style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px' }, 'Kích thước Ø', Din, 'mm  Lỗ', hs, 'Trục', ss, common),
        res, dia, h('p', { class: 'muted', style: 'font-size:11px' }, sel.length ? `Có ${sel.length} kích thước đang chọn — dùng các nút bên dưới để gán.` : 'Mẹo: chọn kích thước trước khi mở bảng tra để gán miền dung sai trực tiếp.'));
      upd();
      const btns = [['Đóng']];
      if (sel.length) btns.unshift(['Gán lỗ', () => assign(hs.value)], ['Gán trục', () => assign(ss.value)], ['Gán lắp ghép', () => assign(hs.value + '/' + ss.value), true]);
      this.modal('Dung sai & lắp ghép ISO 286', body, btns);
    }

    /** In hàng loạt: chọn layout, một file PDF hay mỗi layout một file */
    publishDialog() {
      const app = this.app, d = app.doc; const LY = CAD.Layout;
      const rows = [['', 'Model', null], ...d.layouts.map((L) => [L.name, L.name, L])];
      const checks = rows.map(([n, lbl, L]) => { const cb = h('input', { type: 'checkbox' }); cb.checked = !!L; return [n, cb, lbl, L]; });
      const tbl = h('table', { class: 'tolTbl pubTbl' }, h('tr', {}, h('th', {}, ''), h('th', {}, 'Trang'), h('th', {}, 'Khổ giấy'), h('th', {}, 'Số khung nhìn')));
      for (const [, cb, lbl, L] of checks) {
        const nv = L ? L.ents.filter((e) => e.type === 'vport').length : 0;
        tbl.append(h('tr', {}, h('td', {}, cb), h('td', { 'data-noi18n': true }, lbl), h('td', {}, L ? `${L.paper || ''} ${G.fmt(L.w, 0)}×${G.fmt(L.h, 0)} mm` : CAD.t('vừa A3 ngang')), h('td', {}, L ? String(nv) : '')));
      }
      const sep = h('select'); sep.append(h('option', { value: '0' }, 'Một file PDF nhiều trang'), h('option', { value: '1' }, 'Mỗi layout một file PDF'));
      const all = h('button', { class: 'btn', onclick: () => checks.forEach(([, cb, , L]) => { cb.checked = !!L; }) }, 'Chọn mọi layout');
      const none = h('button', { class: 'btn', onclick: () => checks.forEach(([, cb]) => { cb.checked = false; }) }, 'Bỏ chọn');
      const body = h('div', { style: 'min-width:520px' }, tbl, h('div', { style: 'display:flex;gap:8px;align-items:center;margin-top:8px' }, all, none, h('span', { style: 'flex:1' }), 'Ghi ra', sep),
        h('p', { class: 'muted', style: 'font-size:11px' }, 'Mỗi trang in đúng khổ giấy của layout, nét vector, theo thứ tự tab.'));
      this.modal('In hàng loạt ra PDF', body, [['Huỷ'], ['In ra PDF', () => {
        const names = checks.filter(([, cb]) => cb.checked).map(([n]) => n); if (!names.length) { app.print(CAD.t('Chưa chọn trang nào.'), 'err'); return false; }
        CAD.Commands.vars.pendingPublish = { names, separate: sep.value === '1' }; setTimeout(() => app.runCommand('PUBLISH'), 0); return true;
      }, true]]);
    }
    /** Hộp tiến độ khi đọc file ở luồng nền: phủ vùng vẽ (không sửa nhầm bản vẽ cũ), cửa sổ vẫn phản hồi; onCancel: nút Huỷ */
    loadingBox(name, onCancel) {
      const bar = h('div', { class: 'loadBar' }, h('i')); const msg = h('div', { class: 'loadMsg' }, CAD.t('Đang chuẩn bị…'));
      const pct = h('span', { class: 'loadPct' }, '0%');
      const box = h('div', { class: 'loadBox', role: 'dialog' },
        h('div', { class: 'loadTitle' }, h('span', {}, CAD.t('Đang mở')), ' ', h('b', { 'data-noi18n': true }, name)), bar,
        h('div', { class: 'loadRow' }, msg, pct, h('button', { class: 'btn', onclick: () => onCancel && onCancel() }, 'Huỷ')));
      const ov = h('div', { class: 'loadOverlay' }, box);
      const host = document.querySelector('#canvasWrap') || document.querySelector('main') || document.body; host.append(ov);
      const t0 = Date.now(); ov.style.opacity = '0'; setTimeout(() => { ov.style.opacity = ''; }, 150); // file vừa: không nháy hộp
      return {
        host: ov,
        set(p, stage) { const v = Math.max(0, Math.min(1, p)); bar.firstChild.style.width = (v * 100).toFixed(1) + '%'; pct.textContent = Math.round(v * 100) + '%'; if (stage) msg.textContent = stage + '…'; },
        close() { ov.remove(); void t0; },
      };
    }
    /** Chuỗi kích thước (tolerance stack-up): bảng khâu, kết quả cực đại–cực tiểu / xác suất, kiểm tra yêu cầu */
    stackDialog() {
      const app = this.app, T = CAD.Tol, I = CAD.ISO286;
      const sel = [...app.selection].map((id) => app.doc.get(id)).filter((e) => e && e.type === 'dim' && e.dt !== 'angular');
      const links = sel.map((e) => Object.assign(T.linkFromDim(e), { iso: e.tol && e.tol.mode === 'fit' ? String(e.tol.fit || '').split('/')[0] : '' }));
      if (links.length >= 2) { const big = links.reduce((a, b) => (b.nom > a.nom ? b : a)); links.forEach((l) => { l.dir = l === big ? 1 : -1; }); } // đoán: tổng = khâu tăng, các phần = khâu giảm
      while (links.length < 2) links.push({ name: '', nom: 10, up: 0.1, lo: -0.1, dir: links.length ? -1 : 1, iso: '' });
      const st = Object.assign({ min: '', max: '', k: 1 }, this._stackSpec || {});
      const tb = h('table', { class: 'tolTbl stackTbl' }); const res = h('div', { class: 'stackRes' });
      const num = (v, f) => { const i = h('input', { type: 'number', step: 'any', value: v, style: 'width:78px' }); i.addEventListener('input', () => { f(parseFloat(i.value)); calc(); }); return i; };
      const calc = () => {
        const r = T.stack(links.map((l) => ({ name: l.name, nom: l.nom, up: l.up, lo: l.lo, dir: l.dir })), { spec: { min: parseFloat(st.min), max: parseFloat(st.max) }, k: st.k });
        this._stackSpec = { min: st.min, max: st.max, k: st.k };
        tb.querySelectorAll('.bar').forEach((b, i) => { const l = r && r.links[i]; b.style.width = (l ? l.pWC : 0) + '%'; b.title = l ? `${G.fmt(l.pWC, 1)} % | ${G.fmt(l.pRSS, 1)} %` : ''; });
        if (!r) { res.innerHTML = ''; return; }
        const W = r.wc, R = r.rss, d = 4, fm = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±') + G.fmt(Math.abs(v), d);
        const ok = (b) => `<b class="${b ? 'okc' : 'errc'}">${CAD.t(b ? 'Đạt' : 'Không đạt')}</b>`;
        res.innerHTML = `<table class="tolTbl"><tr><th>${CAD.t('Khâu khép kín A0')}</th><th>${CAD.t('Sai lệch')}</th><th>${CAD.t('Giới hạn (mm)')}</th><th>T0</th>${r.spec ? `<th>${CAD.t('Yêu cầu')}</th>` : ''}</tr>
          <tr><td>${CAD.t('Cực đại–cực tiểu')}</td><td>${G.fmt(W.nom, d)} ${fm(W.up)} / ${fm(W.lo)}</td><td>${G.fmt(W.min, d)} … ${G.fmt(W.max, d)}</td><td>${G.fmt(W.T, d)}</td>${r.spec ? `<td>${ok(r.spec.wcOk)}</td>` : ''}</tr>
          <tr><td>${CAD.t('Xác suất (RSS)')}${r.k !== 1 ? ' ×' + r.k : ''}</td><td>${G.fmt(W.nom, d)} ${fm(R.up)} / ${fm(R.lo)}</td><td>${G.fmt(R.min, d)} … ${G.fmt(R.max, d)}</td><td>${G.fmt(R.T, d)}</td>${r.spec ? `<td>${ok(r.spec.rssOk)}</td>` : ''}</tr></table>
          ${r.spec ? `<p>${CAD.t('Tỉ lệ đạt ước tính (phân bố chuẩn, mỗi khâu ±3σ)')}: <b>${G.fmt(r.spec.yield * 100, 4)} %</b> — ${G.fmt(r.spec.ppm, 0)} ppm</p>` : ''}`;
      };
      const render = () => {
        tb.innerHTML = '';
        tb.append(h('tr', {}, ...['#', 'Khâu', 'Danh nghĩa', 'Miền ISO', 'Sai lệch trên', 'Sai lệch dưới', 'Hướng', 'Đóng góp', ''].map((x) => h('th', {}, x))));
        links.forEach((l, i) => {
          const nm = h('input', { type: 'text', value: l.name || '', style: 'width:110px' }); nm.addEventListener('input', () => { l.name = nm.value; });
          const up = num(+G.fmt(l.up, 4), (v) => { l.up = isFinite(v) ? v : 0; }), lo = num(+G.fmt(l.lo, 4), (v) => { l.lo = isFinite(v) ? v : 0; });
          const iso = h('input', { type: 'text', value: l.iso || '', placeholder: 'H7, g6…', style: 'width:58px', list: 'isoClasses' });
          const applyIso = () => { const c = iso.value.trim(); l.iso = c; if (!c) return; const dv = I.deviations(c, l.nom); if (!dv) { iso.classList.add('bad'); return; } iso.classList.remove('bad'); l.up = dv.up / 1000; l.lo = dv.lo / 1000; up.value = +G.fmt(l.up, 4); lo.value = +G.fmt(l.lo, 4); calc(); };
          iso.addEventListener('change', applyIso);
          const nom = num(+G.fmt(l.nom, 4), (v) => { l.nom = isFinite(v) ? v : 0; }); nom.addEventListener('change', applyIso);
          const dir = h('select', {}, h('option', { value: '1' }, 'tăng (+)'), h('option', { value: '-1' }, 'giảm (−)')); dir.value = String(l.dir); dir.addEventListener('change', () => { l.dir = +dir.value; calc(); });
          const del = h('button', { class: 'btn', title: 'Xoá khâu', onclick: () => { if (links.length > 1) { links.splice(i, 1); render(); } } }, '×');
          tb.append(h('tr', {}, h('td', {}, String(i + 1)), h('td', {}, nm), h('td', {}, nom), h('td', {}, iso), h('td', {}, up), h('td', {}, lo), h('td', {}, dir), h('td', { style: 'width:90px' }, h('div', { class: 'barBox' }, h('div', { class: 'bar' }))), h('td', {}, del)));
        });
        calc();
      };
      const add = h('button', { class: 'btn', onclick: () => { links.push({ name: '', nom: 10, up: 0.1, lo: -0.1, dir: -1, iso: '' }); render(); } }, '+ Thêm khâu');
      const mn = h('input', { type: 'number', step: 'any', value: st.min, style: 'width:80px' }), mx = h('input', { type: 'number', step: 'any', value: st.max, style: 'width:80px' });
      mn.addEventListener('input', () => { st.min = mn.value; calc(); }); mx.addEventListener('input', () => { st.max = mx.value; calc(); });
      const kk = h('select', {}, h('option', { value: '1' }, 'RSS chuẩn (k = 1)'), h('option', { value: '1.5' }, 'RSS hiệu chỉnh Bender (k = 1,5)')); kk.value = String(st.k); kk.addEventListener('change', () => { st.k = +kk.value; calc(); });
      const body = h('div', { style: 'min-width:720px' },
        h('p', { class: 'muted', style: 'font-size:11px;margin-top:0' }, sel.length >= 2 ? 'Đã lấy các kích thước đang chọn. Mặc định: kích thước lớn nhất là khâu tăng, các kích thước còn lại là khâu giảm — kiểm tra lại hướng từng khâu.' : 'Mẹo: chọn các kích thước của chuỗi trước khi mở để lấy giá trị và dung sai tự động. Sai lệch nhập theo mm.'),
        tb, h('div', { style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0' }, add, 'Yêu cầu khâu khép kín: nhỏ nhất', mn, 'lớn nhất', mx, kk),
        res);
      render();
      this.modal('Chuỗi kích thước (tolerance stack-up)', body, [['Đóng'], ['Ghi bảng lên bản vẽ', () => {
        CAD.Commands.vars.pendingStack = { links: links.map((l) => ({ name: l.name, nom: l.nom, up: l.up, lo: l.lo, dir: l.dir })), spec: { min: parseFloat(st.min), max: parseFloat(st.max) }, k: st.k, place: true };
        setTimeout(() => app.runCommand('STACKUP'), 0);
      }, true]]);
    }

    layerDialog() {
      const app = this.app, d = app.doc;
      const tbl = h('table', { class: 'lt' });
      const render = () => {
        tbl.innerHTML = '<tr><th>Hiện hành</th><th>Tên</th><th>Bật</th><th>Đóng băng</th><th>Khoá</th><th>In</th><th>Màu</th><th>Kiểu đường</th><th>Bề dày</th><th>Trong suốt</th>' + (d.pst ? '<th>Kiểu nét in</th>' : '') + '<th>Đối tượng</th><th></th></tr>';
        for (const l of d.layers) {
          const cnt = d.entities.filter((e) => e.layer.toUpperCase() === l.name.toUpperCase()).length;
          const tr = h('tr', { class: l.name === d.curLayer ? 'cur' : '' });
          const cur = h('input', { type: 'radio', name: 'curL' }); cur.checked = l.name === d.curLayer; cur.addEventListener('change', () => { d.curLayer = l.name; render(); app.ui.refreshAll(); });
          const nm = h('input', { type: 'text', value: l.name, disabled: l.name === '0' });
          nm.addEventListener('change', () => {
            const nn = nm.value.trim(); if (!nn || (d.layer(nn) && d.layer(nn) !== l)) { nm.value = l.name; app.print('Tên layer không hợp lệ hoặc đã tồn tại.', 'err'); return; }
            app.commit('RENAME', () => { CAD.Syms.renameLayer(d, l, nn); });
            render();
          });
          const cb = (f) => { const c = h('input', { type: 'checkbox' }); c.checked = !!l[f]; c.addEventListener('change', () => { if (f === 'frozen' && l.name === d.curLayer) { c.checked = false; return; } app.commit('LAYER', () => { l[f] = c.checked; }); }); return c; };
          const col = h('select'); this.colorOptions(col, l.color, false);
          col.addEventListener('change', () => { if (col.value === 'MORE') { this.aciPicker((c) => { app.commit('LAYER', () => { l.color = c; }); this.layerDialog(); }); return; } app.commit('LAYER', () => { l.color = +col.value; }); });
          const lt = h('select'); this.ltOptions(lt, (l.lt || 'CONTINUOUS').toUpperCase(), false); lt.addEventListener('change', () => app.commit('LAYER', () => { l.lt = lt.value; }));
          const lw = h('select'); this.lwOptions(lw, l.lw == null ? -3 : l.lw, false); lw.addEventListener('change', () => app.commit('LAYER', () => { l.lw = +lw.value; }));
          const tr0 = h('select'); this.trOptions(tr0, l.tr || 0, false); tr0.addEventListener('change', () => app.commit('LAYER', () => { if (+tr0.value) l.tr = +tr0.value; else delete l.tr; }));
          const pst = h('select'); if (d.pst) { this.pstOptions(pst, l.pst, false); pst.addEventListener('change', () => app.commit('LAYER', () => CAD.Commands.setPst(l, pst.value, true))); }
          const del = h('button', { class: 'btn', title: 'Xoá layer (chỉ khi rỗng)' }, 'Xoá');
          del.addEventListener('click', () => {
            if (l.name === '0' || l.name === d.curLayer || cnt > 0 || CAD.Syms.layerUsed(d, l.name)) { app.print('Chỉ xoá được layer rỗng, không phải layer 0 hoặc layer hiện hành.', 'err'); return; }
            app.commit('LAYER', () => { d.layers = d.layers.filter((x) => x !== l); }); render();
          });
          tr.append(h('td', {}, cur), h('td', {}, nm), h('td', {}, cb('on')), h('td', {}, cb('frozen')), h('td', {}, cb('locked')), h('td', {}, cb('plot')), h('td', {}, h('span', { class: 'swatch', style: `background:${typeof l.color === 'number' ? CAD.ACI[l.color] : l.color};margin-right:4px` }), col), h('td', {}, lt), h('td', {}, lw), h('td', {}, tr0), ...(d.pst ? [h('td', {}, pst)] : []), h('td', {}, String(cnt)), h('td', {}, del));
          tbl.append(tr);
        }
      };
      render(); if (d.pst) app.pstReady(render);
      const add = h('button', { class: 'btn', onclick: () => { let i = 1; while (d.layer('Layer' + i)) i++; app.commit('LAYER', () => d.ensureLayer('Layer' + i, { lw: -3 })); render(); } }, '+ Layer mới');
      const tplSel = h('select'); tplSel.append(h('option', { value: '' }, 'Nạp bộ layer mẫu…')); for (const [k, v] of Object.entries(CAD.LAYER_TEMPLATES)) tplSel.append(h('option', { value: k }, v.name));
      tplSel.addEventListener('change', () => { if (tplSel.value) { app.applyTemplate(tplSel.value); render(); } tplSel.value = ''; });
      this.modal('Quản lý Layer', h('div', {}, h('div', { style: 'display:flex;gap:8px;margin-bottom:8px' }, add, tplSel), h('div', { style: 'max-height:60vh;overflow:auto' }, tbl)));
    }

    osnapDialog() {
      const app = this.app; const box = h('div', { class: 'grid2' });
      for (const [k, lbl] of CAD.OSNAP_MODES) {
        const c = h('input', { type: 'checkbox' }); c.checked = app.osnapModes.has(k);
        c.addEventListener('change', () => { if (c.checked) app.osnapModes.add(k); else app.osnapModes.delete(k); app.saveSettings(); });
        box.append(h('label', { class: 'chk' }, c, lbl));
      }
      const gs = h('input', { type: 'number', step: 'any', value: app.snapSpacing }); gs.addEventListener('change', () => { const v = parseFloat(gs.value); if (v > 0) { app.snapSpacing = v; app.view.gridSpacing = v; app.view.redraw(); app.saveSettings(); } });
      const pa = h('select'); [5, 10, 15, 18, 22.5, 30, 45, 90].forEach((a) => pa.append(h('option', { value: a }, a + '°'))); pa.value = String(app.polarInc);
      pa.addEventListener('change', () => { app.polarInc = +pa.value; app.saveSettings(); });
      const body = h('div', {}, h('div', { class: 'cat', style: 'margin-bottom:6px;color:var(--accent2)' }, CAD.Keys.tip(this.app.opt.keys, 'Chế độ bắt điểm đối tượng (F3)')), box,
        h('div', { style: 'margin-top:12px' }, h('div', { class: 'field' }, h('label', {}, 'Bước lưới/SNAP'), gs), h('div', { class: 'field' }, h('label', {}, 'Góc POLAR'), pa)));
      this.modal('Thiết lập bản vẽ (DSETTINGS)', body);
    }

    /** Thiết lập ràng buộc (CONSTRAINTSETTINGS): loại nào tự suy ra, tự gắn (kèm thứ tự ưu tiên), hiện ký hiệu; dung sai tự gắn */
    /** Lớp trong PDF gắn ngoài (ULAYERS): đang chọn PDF nào thì sửa riêng các đối tượng đó, không thì sửa mọi lần gắn của cùng tệp, cùng trang */
    /** Hỏi mật khẩu mở PDF → chuỗi, hoặc null nếu bỏ qua */
    pdfPassDialog(name, bad) {
      return new Promise((done) => {
        const i = h('input', { type: 'password', autocomplete: 'off', style: 'width:100%' }), ok = () => { if (!i.value) return false; done(i.value); };
        const close = this.modal('PDF có mật khẩu', h('div', { style: 'min-width:360px' }, h('div', { class: 'field' }, h('label', {}, 'Tệp'), h('span', { 'data-noi18n': true }, name)), h('div', { class: 'field' }, h('label', {}, 'Mật khẩu'), i), h('div', { style: 'opacity:.75;margin-top:6px' }, bad ? 'Mật khẩu chưa đúng, gõ lại.' : 'Mật khẩu chỉ nhớ tới khi đóng chương trình, không ghi vào bản vẽ.')), [['Bỏ qua', () => done(null)], ['Mở', ok, true]], () => done(null));
        i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ok() !== false) close(); });
      });
    }
    uLayersDialog() {
      const app = this.app, d = app.doc, I = CAD.Image, all = I.list(d).flatMap((q) => q.es).filter((e) => e.pg != null), sel = all.filter((e) => app.selection.has(e.id)), M = new Map(); for (const e of sel.length ? sel : all) { const k = `${I.nameOf(e.path)} - ${e.pg}`; if (!M.has(k)) M.set(k, []); M.get(k).push(e); }
      const pend = new Map(), pick = h('select', { style: 'width:100%' }, ...[...M].map(([k, l]) => h('option', { value: k }, l.length > 1 ? `${k} (${l.length})` : k))), tb = h('table', { class: 'lt' }), of = (k) => { if (!pend.has(k)) pend.set(k, new Set(I.layers(M.get(k)[0], d).filter((l) => l.on).map((l) => l.n))); return pend.get(k); };
      const draw = () => {
        const k = pick.value, e = M.get(k)[0], L = I.layers(e, d), on = of(k), st = I.get(e, d).st, all = h('input', { type: 'checkbox' }); all.checked = L.every((l) => on.has(l.n)); all.addEventListener('change', () => { for (const l of L) if (all.checked) on.add(l.n); else on.delete(l.n); draw(); });
        tb.replaceChildren(...(L.length ? [h('tr', {}, h('th', { style: 'width:60px' }, h('label', { class: 'chk' }, all, 'Hiện')), h('th', {}, 'Tên lớp')), ...L.map((l) => { const i = h('input', { type: 'checkbox' }); i.checked = on.has(l.n); i.addEventListener('change', () => { if (i.checked) on.add(l.n); else on.delete(l.n); all.checked = L.every((q) => on.has(q.n)); }); return h('tr', { 'data-k': l.n }, h('td', {}, i), h('td', {}, l.n)); })] : [h('tr', {}, h('td', {}, st === 'ok' ? 'Tệp PDF này không có lớp.' : st === 'wait' ? 'Đang đọc tệp PDF, mở lại sau giây lát.' : 'Không tìm thấy tệp PDF.'))]));
        if (CAD.I18N && CAD.I18N.apply) CAD.I18N.apply(tb);
      };
      pick.addEventListener('change', draw); draw();
      this.modal('Lớp trong PDF (ULAYERS)', h('div', { style: 'min-width:380px' }, h('div', { class: 'field' }, h('label', {}, 'PDF gắn ngoài'), pick), h('div', { style: 'max-height:50vh;overflow:auto' }, tb)), [['Huỷ'], ['OK', () => {
        const ch = []; for (const [k, on] of pend) for (const e of M.get(k)) { const q = I.setLayers({ path: e.path, pg: e.pg, px: e.px, lo: e.lo, ln: e.ln }, d, on); if (I.layOf(q) !== I.layOf(e)) ch.push([e, q]); } if (!ch.length) return;
        app.commit('ULAYERS', () => { for (const [e, q] of ch) for (const f of ['lo', 'ln']) if (q[f]) e[f] = q[f]; else delete e[f]; d.blockVer = (d.blockVer || 0) + 1; }); app.view.refreshGeometry();
      }, true]]);
    }
    consSetDialog() {
      const app = this.app, C = CAD.Cons; let o = JSON.parse(JSON.stringify(C.cset())); const COL = [['inf', 'Tự suy ra', C.INFER], ['auto', 'Tự gắn', C.AUTO], ['bar', 'Hiện ký hiệu', C.BARS]], tb = h('table', { class: 'lt cset' });
      const chk = (on, fn) => { const i = h('input', { type: 'checkbox' }); i.checked = on; i.addEventListener('change', () => fn(i.checked)); return i; }, num = (v) => h('input', { type: 'number', step: 'any', min: 0, value: v, style: 'width:90px' });
      const draw = () => {
        const set = (f, ks, on) => { o[f] = on ? o[f].filter((k) => !ks.includes(k)) : [...new Set([...o[f], ...ks])]; draw(); };
        const move = (k, s) => { const i = o.ord.indexOf(k), j = i + s; if (j < 0 || j >= o.ord.length) return; [o.ord[i], o.ord[j]] = [o.ord[j], o.ord[i]]; draw(); };
        tb.replaceChildren(h('tr', {}, h('th', {}, 'Loại ràng buộc'), ...COL.map(([f, t, all]) => h('th', {}, h('label', { class: 'chk' }, chk(o[f].length === 0, (v) => set(f, all, v)), t))), h('th', {}, 'Ưu tiên')),
          ...[...o.ord, ...C.BARS.filter((k) => !o.ord.includes(k))].map((k) => h('tr', { 'data-k': k }, h('td', {}, C.NAMES[k]), ...COL.map(([f, , all]) => h('td', {}, all.includes(k) ? chk(!o[f].includes(k), (v) => set(f, [k], v)) : '')), h('td', {}, ...(o.ord.includes(k) ? [h('button', { class: 'btn mini', title: 'Lên', onclick: () => move(k, -1) }, '▲'), h('button', { class: 'btn mini', title: 'Xuống', onclick: () => move(k, 1) }, '▼')] : [])))));
        if (CAD.I18N && CAD.I18N.apply) CAD.I18N.apply(tb);
      };
      const inf = chk(!!app.tog.infer, () => {}), tan = chk(o.tanPt, (v) => { o.tanPt = v; }), per = chk(o.perPt, (v) => { o.perPt = v; }), td = num(o.tolD), ta = num(o.tolA), line = (i, t) => h('label', { class: 'chk', style: 'margin:5px 0' }, i, h('span', {}, t)), cat = (t) => h('div', { class: 'cat', style: 'margin:10px 0 4px;color:var(--muted)' }, t);
      const body = h('div', { style: 'min-width:460px' }, line(inf, 'Tự suy ra ràng buộc lúc vẽ (CONSTRAINTINFER)'), tb, cat('Khi tự gắn (AUTOCONSTRAIN)'), line(tan, 'Tiếp tuyến: hai đối tượng phải chạm nhau ở tiếp điểm'), line(per, 'Vuông góc: hai đối tượng phải gặp nhau'), h('div', { class: 'field' }, h('label', {}, 'Dung sai khoảng cách'), td), h('div', { class: 'field' }, h('label', {}, 'Dung sai góc (độ)'), ta)); draw();
      this.modal('Thiết lập ràng buộc (CONSTRAINTSETTINGS)', body, [['Mặc định', () => { o = C.cleanSet(); tan.checked = o.tanPt; per.checked = o.perPt; td.value = o.tolD; ta.value = o.tolA; draw(); return false; }], ['Huỷ'], ['OK', () => {
        const a = parseFloat(td.value), b = parseFloat(ta.value); if (!(a >= 0 && a <= 1e6)) { td.focus(); return false; } if (!(b >= 0 && b <= 45)) { ta.focus(); return false; }
        o.tolD = a; o.tolA = b; CAD.vars.cset = C.cleanSet(o); if (inf.checked !== !!app.tog.infer) app.toggle('infer'); app.saveSettings(); app.view.redraw();
      }, true]]);
    }

    /** Kiểu kích thước có tên: chọn kiểu để sửa, tạo kiểu mới từ kiểu đang sửa; Áp dụng = lưu và đặt kiểu đang chọn hiện hành */
    /** Hình mẫu trong hộp kiểu: make(q) thêm đối tượng vào bản vẽ tạm q (dùng chung khối, bảng kiểu của bản vẽ); vẽ như bản in, trên nền trắng */
    sampleSvg(make) {
      const d = this.app.doc, back = CAD.curDoc, q = new CAD.Doc();
      try {
        q.blocks = Object.assign({}, d.blocks); if (d.syms) q.syms = JSON.parse(JSON.stringify(d.syms)); q.dimStyle = Object.assign({}, d.dimStyle); CAD.curDoc = q; make(q); q.rebuildIndex();
        const b = q.extents(); if (!G.bboxValid(b)) return ''; const W = Math.max(b.maxx - b.minx, (b.maxy - b.miny) * 4) || 1;
        return Object.create(this.app.view, { doc: { value: q } }).toSVG(null, null, { unit: W / 110, pad: W * 0.045, noLw: true });
      } catch (err) { return ''; } finally { CAD.curDoc = back; }
    }
    /** Khung hình mẫu: vẽ lại khi đổi ô nào trong grid; phông nạp chậm thì vẽ lại sau một lát */
    sampleBox(grid, make, H) {
      const el = h('div', { class: 'stylePrev', style: `height:${H}px` }); let n = 0;
      const draw = () => { const s = this.sampleSvg(make); el.innerHTML = s.replace(/^<svg /, '<svg preserveAspectRatio="xMidYMid meet" ').replace(/ width="[^"]*mm" height="[^"]*mm"/, ' width="100%" height="100%"'); };
      const upd = () => { const k = ++n; draw(); for (const t of [250, 1000]) setTimeout(() => { if (k === n && el.isConnected) draw(); }, t); }; grid.addEventListener('change', upd); return { el, upd };
    }
    dimStyleDialog() {
      const app = this.app, Y = CAD.Syms, { list, cur } = Y.dimList(app.doc);
      const work = list.map((x) => ({ n: x.n, p: Object.assign({}, x.p) })); let st = work.find((x) => x.n === cur) || work[0];
      const pick = h('select'); const grid = h('div', { class: 'grid2' });
      const fill = () => { pick.innerHTML = ''; for (const x of work) pick.append(h('option', { value: x.n }, x.n + (x.n === cur ? ' ★' : ''))); pick.value = st.n; };
      const build = () => {
        const p = st.p; grid.innerHTML = '';
        const f = (k, lbl, dv) => { const i = h('input', { type: 'number', step: 'any', value: p[k] == null && dv != null ? dv : p[k] }); i.addEventListener('change', () => { const v = parseFloat(i.value); if (isFinite(v)) p[k] = v; }); return h('div', { class: 'field' }, h('label', {}, lbl), i); };
        const sel = (k, lbl, L) => { const i = h('select'); L.forEach(([v, t]) => i.append(h('option', { value: v }, CAD.t(t)))); const cur = +p[k] || 0; if (!L.some(([v]) => v === cur)) i.append(h('option', { value: cur }, String(cur))); i.value = String(cur); i.addEventListener('change', () => { p[k] = +i.value; }); return h('div', { class: 'field' }, h('label', {}, lbl), i); };
        const blk = h('select'); if (p.dimblk === 'dot') p.dimblk = '_DotSmall';
        const AR = E.Arrows, own = Object.entries(app.doc.blocks).filter(([k, b]) => !/^[*_]/.test(k) && b.ents && b.ents.length && !(b.xref)).map(([k, b]) => b.name || k).sort();
        const std = AR.list.map((a) => a[0]), known = new Set(['closed', 'tick', ...std, ...own]); if (!known.has(p.dimblk)) { const s = std.find((x) => x.toUpperCase() === String(p.dimblk).toUpperCase()); if (s) p.dimblk = s; else own.unshift(p.dimblk); }
        [['closed', 'Mũi tên đặc (Cơ khí)'], ['tick', 'Gạch chéo (Kiến trúc)'], ...AR.list].forEach(([v, l]) => blk.append(h('option', { value: v }, l)));
        if (own.length) { const og = h('optgroup', { label: CAD.t('Khối trong bản vẽ') }); own.forEach((n) => og.append(h('option', { value: n }, n))); blk.append(og); } blk.value = p.dimblk;
        blk.addEventListener('change', () => { p.dimblk = blk.value; });
        const post = h('input', { type: 'text', value: p.dimpost || '' }); post.addEventListener('change', () => { p.dimpost = post.value; });
        grid.append(f('dimtxt', 'Cao chữ'), f('dimasz', 'Cỡ mũi tên'), f('dimexo', 'Hở đường gióng'), f('dimexe', 'Vượt đường gióng'),
          f('dimgap', 'Khe chữ'), f('dimbreak', 'Khe ngắt (DIMBREAK)', 3.75), f('dimdec', 'Số thập phân'), f('dimadec', 'TP góc'), f('dimscale', 'Tỉ lệ tổng (DIMSCALE)'),
          sel('dimtad', 'Vị trí chữ (DIMTAD)', [[1, 'Trên đường kích thước'], [0, 'Giữa đường kích thước'], [4, 'Dưới đường kích thước']]),
          sel('dimjust', 'Chữ dọc đường kích thước (DIMJUST)', [[0, 'Giữa hai đường gióng'], [1, 'Cạnh đường gióng thứ nhất'], [2, 'Cạnh đường gióng thứ hai'], [3, 'Dọc đường gióng thứ nhất'], [4, 'Dọc đường gióng thứ hai']]),
          sel('dimatfit', 'Khi chật (DIMATFIT)', [[3, 'Chữ hoặc mũi tên ra ngoài, cách vừa nhất'], [1, 'Mũi tên ra ngoài trước'], [2, 'Chữ ra ngoài trước'], [0, 'Cả chữ và mũi tên ra ngoài']]),
          sel('dimtmove', 'Chữ không vừa đặt ở (DIMTMOVE)', [[0, 'Cạnh đường gióng'], [1, 'Phía trên, có đường dẫn'], [2, 'Phía trên, không đường dẫn']]),
          sel('dimtix', 'Luôn giữ chữ ở giữa (DIMTIX)', [[0, 'Không'], [1, 'Có']]), sel('dimsoxd', 'Bỏ mũi tên khi không vừa (DIMSOXD)', [[0, 'Không'], [1, 'Có']]),
          sel('dimtofl', 'Luôn vẽ nét giữa hai đường gióng (DIMTOFL)', [[1, 'Có'], [0, 'Không']]),
          sel('dimtih', 'Chữ nằm trong hai đường gióng (DIMTIH)', [[0, 'Dọc theo đường kích thước'], [1, 'Nằm ngang']]), sel('dimtoh', 'Chữ nằm ngoài hai đường gióng (DIMTOH)', [[0, 'Dọc theo đường kích thước'], [1, 'Nằm ngang']]),
          sel('dimclrd', 'Màu đường kích thước, mũi tên (DIMCLRD)', dimCols()), sel('dimclre', 'Màu đường gióng (DIMCLRE)', dimCols()), sel('dimclrt', 'Màu chữ kích thước (DIMCLRT)', dimCols()),
          sel('dimse1', 'Đường gióng thứ nhất (DIMSE1)', [[0, 'Hiện'], [1, 'Ẩn']]), sel('dimse2', 'Đường gióng thứ hai (DIMSE2)', [[0, 'Hiện'], [1, 'Ẩn']]),
          sel('dimsd1', 'Nửa đường kích thước thứ nhất (DIMSD1)', [[0, 'Hiện'], [1, 'Ẩn']]), sel('dimsd2', 'Nửa đường kích thước thứ hai (DIMSD2)', [[0, 'Hiện'], [1, 'Ẩn']]),
          sel('dimtfill', 'Nền chữ (DIMTFILL)', FILLS), sel('dimtfillclr', 'Màu nền chữ (DIMTFILLCLR)', dimCols()), f('dimlfac', 'Hệ số đo (DIMLFAC)'), f('dimrnd', 'Làm tròn số đo (DIMRND)'), f('dimtsz', 'Cỡ gạch chéo (DIMTSZ), 0: bằng cỡ mũi tên'), f('dimdle', 'Đường kích thước vượt gạch chéo (DIMDLE)'),
          h('div', { class: 'field' }, h('label', {}, 'Ký hiệu đầu'), blk), h('div', { class: 'field' }, h('label', {}, 'Hậu tố'), post));
      };
      pick.addEventListener('change', () => { st = work.find((x) => x.n === pick.value) || st; build(); });
      const nn = h('input', { type: 'text', placeholder: CAD.t('Tên kiểu mới') });
      const add = h('button', { class: 'btn', style: 'white-space:nowrap;flex:none', onclick: () => {
        const n = nn.value.trim(); if (!n) return; if (work.some((x) => x.n.toUpperCase() === n.toUpperCase())) { app.print(CAD.t('Đã có kiểu kích thước') + ` "${n}".`, 'err'); return; }
        st = { n, p: Object.assign({}, st.p) }; work.push(st); nn.value = ''; fill(); build();
      } }, 'Tạo mới');
      const pv = this.sampleBox(grid, (q) => {
        const p = Object.assign({}, st.p); for (const b of [p.dimblk, p.dimblk1, p.dimblk2]) if (b) E.Arrows.define(q, b); q.dimStyle = p; delete q.syms;
        const u = (+p.dimtxt > 0 ? +p.dimtxt : 2.5) * (+p.dimscale > 0 ? +p.dimscale : 1), P = (x, y) => ({ x: x * u, y: y * u }), at = { layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, L = (a, b) => q.add({ type: 'line', p1: a, p2: b, ...at }), D = (o) => q.add({ type: 'dim', ...at, ...o });
        const V = [P(0, 0), P(22, 0), P(22, 5), P(14, 11), P(0, 11)]; V.forEach((a, i) => L(a, V[(i + 1) % V.length]));
        D({ dt: 'linear', p1: V[0], p2: V[1], p3: P(11, -4), rot: 0 }); D({ dt: 'linear', p1: V[4], p2: V[0], p3: P(-4, 5), rot: Math.PI / 2 }); D({ dt: 'aligned', p1: V[2], p2: V[3], p3: P(20.4, 11.2) });
        q.add({ type: 'circle', c: P(7, 5.5), r: 3 * u, ...at }); D({ dt: 'radius', c: P(7, 5.5), r: 3 * u, tp: P(12.5, 8) });
        const c = P(29, 0); L(c, P(40, 0)); L(c, G.add(c, P(6.5, 9.5))); D({ dt: 'angular', c, r: 8.5 * u, a1: 0, a2: Math.atan2(9.5, 6.5) });
      }, 170);
      pick.addEventListener('change', pv.upd); fill(); build(); pv.upd();
      const body = h('div', {}, h('div', { class: 'field' }, h('label', {}, 'Tên kiểu'), pick), h('div', { class: 'field', style: 'display:flex;gap:6px' }, nn, add), pv.el,
        h('div', { class: 'cat', style: 'margin:6px 0;color:var(--muted)' }, CAD.t('Áp dụng: lưu các kiểu và đặt kiểu đang chọn làm hiện hành (★).')), grid);
      this.modal('Kiểu kích thước (DIMSTYLE)', body, [['Huỷ'], ['Áp dụng', () => { app.commit('DIMSTYLE', () => Y.setDims(app.doc, work, st.n)); }, true]]);
    }

    /** Ô chọn phông: gõ để lọc hoặc mở danh sách, mỗi họ phông hiện bằng chính phông đó. list() → [{ v: giá trị, t: chữ hiện, css: họ phông, tag }]; ok(v, gõ tay?) gọi khi chọn */
    fontBox(value, list, ok) {
      const inp = h('input', { type: 'text', value: value || '', 'data-noi18n': true, spellcheck: 'false', autocomplete: 'off' }), btn = h('button', { class: 'btn', type: 'button', title: CAD.t('Danh sách phông'), tabindex: '-1' }, '▾'), el = h('div', { class: 'fontBox' }, inp, btn); let pop = null, L = [], at = -1, last = inp.value;
      const low = (x) => String(x).toLowerCase(), shut = () => { if (pop) pop.remove(); pop = null; window.removeEventListener('mousedown', out, true); }, out = (ev) => { if (!el.contains(ev.target) && !(pop && pop.contains(ev.target))) { shut(); typed(); } };
      const take = (v, hand) => { shut(); last = inp.value = v; ok(v, !!hand); }, typed = () => { const v = inp.value.trim(); if (v === last) return; const q = list().find((x) => low(x.t) === low(v) || low(x.v) === low(v)); take(q ? q.v : v, !q); };
      const mark = (i) => { const C = pop ? pop.children : []; if (C[at]) C[at].classList.remove('on'); at = L.length ? Math.max(0, Math.min(L.length - 1, i)) : -1; if (C[at]) { C[at].classList.add('on'); C[at].scrollIntoView({ block: 'nearest' }); } };
      const show = (all) => {
        const s = low(inp.value.trim()), A = list(); L = all || !s ? A : A.filter((x) => low(x.t).includes(s)).sort((a, b) => !low(a.t).startsWith(s) - !low(b.t).startsWith(s)); if (!pop) { pop = h('div', { class: 'fontPop', 'data-noi18n': true }); ($('#modalBox') || document.body).append(pop); window.addEventListener('mousedown', out, true); }
        pop.innerHTML = ''; L.forEach((x) => { const t = h('span', {}, x.t); if (x.css) t.style.fontFamily = `"${x.css.replace(/["\\]/g, '')}", sans-serif`; const r = h('div', {}, t, x.tag ? h('small', {}, x.tag) : ''); r.addEventListener('mousedown', (ev) => { ev.preventDefault(); take(x.v); }); pop.append(r); }); if (!L.length) pop.append(h('div', { class: 'none' }, CAD.t('Không có phông khớp')));
        const b = el.getBoundingClientRect(), H = Math.min(300, pop.scrollHeight + 2), dn = window.innerHeight - b.bottom - 8, up = dn < H && b.top > dn; const W = Math.max(b.width, 320); pop.style.left = Math.max(4, Math.min(b.left, window.innerWidth - W - 4)) + 'px'; pop.style.width = W + 'px'; pop.style.maxHeight = Math.min(300, up ? b.top - 8 : dn) + 'px'; if (up) { pop.style.top = ''; pop.style.bottom = window.innerHeight - b.top + 2 + 'px'; } else { pop.style.bottom = ''; pop.style.top = b.bottom + 2 + 'px'; }
        at = -1; mark(all ? Math.max(0, L.findIndex((x) => low(x.v) === low(last))) : 0);
      };
      btn.addEventListener('mousedown', (ev) => { ev.preventDefault(); if (btn.disabled) return; inp.focus(); inp.select(); if (pop) shut(); else show(true); }); inp.addEventListener('input', (ev) => { ev.stopPropagation(); show(false); }); inp.addEventListener('change', (ev) => { ev.stopPropagation(); if (!pop) typed(); }); inp.addEventListener('blur', () => { if (pop) shut(); if (el.isConnected) typed(); });
      inp.addEventListener('keydown', (ev) => {
        const k = ev.key; if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'PageDown' || k === 'PageUp') { ev.preventDefault(); if (!pop) show(true); else mark(at + { ArrowDown: 1, ArrowUp: -1, PageDown: 9, PageUp: -9 }[k]); }
        else if (k === 'Enter') { ev.preventDefault(); if (pop && L[at] && low(inp.value.trim()) !== low(last)) take(L[at].v); else if (pop && L[at]) take(L[at].v); else typed(); } else if (k === 'Escape' && pop) { ev.stopPropagation(); shut(); inp.value = last; }
      });
      return { el, inp, set(v) { last = inp.value = v; }, lock(f) { inp.disabled = btn.disabled = f; } };
    }
    /** Kiểu chữ (STYLE): tên, phông, dáng chữ, chiều cao cố định, hệ số rộng, góc nghiêng; đổi tên, xoá kiểu; Áp dụng = lưu và đặt kiểu đang chọn hiện hành */
    textStyleDialog() {
      const app = this.app, Y = CAD.Syms, Fo = CAD.Fonts; const cur = Y.curText(app.doc).n, used = Y.usedTexts(app.doc), from = new Map(); // from: kiểu đang sửa → tên trong bản vẽ
      const work = Y.textList(app.doc).map((t) => { const q = Object.assign({}, t); from.set(q, t.n); return q; }); let st = work.find((t) => t.n === cur) || work[0];
      const pick = h('select'); const grid = h('div', { class: 'grid2' });
      const fill = () => { pick.innerHTML = ''; for (const t of work) pick.append(h('option', { value: t.n }, t.n + (from.get(t) === cur ? ' ★' : ''))); pick.value = st.n; };
      const build = () => {
        grid.innerHTML = '';
        const num = (k, lbl, min) => { const i = h('input', { type: 'number', step: 'any', value: +st[k] || 0 }); i.addEventListener('change', () => { const v = parseFloat(i.value); if (isFinite(v) && v >= min) st[k] = v; }); return h('div', { class: 'field' }, h('label', {}, lbl), i); };
        const gen = (b, lbl) => { const s = h('select', { title: CAD.t('Áp dụng cho chữ một dòng và thuộc tính tạo mới; chữ nhiều dòng luôn hiện thường') }, h('option', { value: 0 }, 'Không'), h('option', { value: 1 }, 'Có')); s.value = (st.gen || 0) & b ? '1' : '0'; s.addEventListener('change', () => { st.gen = s.value === '1' ? (st.gen || 0) | b : (st.gen || 0) & ~b; }); return h('div', { class: 'field' }, h('label', {}, lbl), s); };
        let chg = false; const moved = () => { chg = true; face(); dirOn(); grid.dispatchEvent(new Event('change')); }, famRow = (q) => Fo.families().find((x) => x.n.toLowerCase() === q.n.toLowerCase()), label = () => { const q = Fo.famOf(st); return q ? q.n : st.f || ''; };
        const shx = (big) => Fo.shxList().filter((x) => (x.t === 'bigfont') === big).map((x) => ({ v: x.f, t: x.f, tag: 'SHX' })).sort((a, b) => a.t.localeCompare(b.t));
        const font = this.fontBox(label(), () => [...Fo.families().map((x) => ({ v: x.n, t: x.n, css: x.st[0].k >> 8 === 2 ? '' : x.n, tag: 'TrueType' })), ...shx(false)], (v) => { const q = Fo.famOf(st); if (!v) { font.set(label()); return; } const [qb, qi] = q ? Fo.shape(q, famRow(q)) : [false, false]; if (!Fo.pick(st, v, qb, qi)) Fo.setFont(st, v); else if (!famRow(st.fam).st.some((x) => x.b === qb && x.i === qi)) Fo.pick(st, v, false, false); /* họ mới không có dáng đang chọn */ font.set(label()); moved(); });
        const big = this.fontBox(st.b || '', () => [{ v: '', t: '—' }, ...shx(true)], (v) => { st.b = v && !/\.\w{2,4}$/.test(v) ? v + '.shx' : v; big.set(st.b); moved(); });
        const sty = h('select'), note = h('div', { class: 'cat fontNote' }); sty.addEventListener('change', () => { const q = Fo.famOf(st), k = +sty.value; if (q) { if (!Fo.pick(st, q.n, k & 1, k & 2)) st.fam = Object.assign({}, q, { b: !!(k & 1), i: !!(k & 2) }); chg = true; } });
        const face = () => { // dáng chữ của họ phông; phông nét không có dáng, phông TrueType không có phông lớn
          const q = Fo.famOf(st), F = q && famRow(q), S = q ? Fo.shape(q, F) : [], K = new Set(F ? F.st.map((x) => x.b + 2 * x.i) : []), k = +!!S[0] + 2 * !!S[1]; K.add(k); sty.innerHTML = '';
          for (const [v, t] of [[0, 'Thường'], [1, 'Đậm'], [2, 'Nghiêng'], [3, 'Đậm nghiêng']]) if (K.has(v)) sty.append(h('option', { value: v }, CAD.t(t))); sty.value = String(k); sty.disabled = !q; big.lock(!!q || !st.f); big.set(st.b || '');
          const miss = [q ? !F && !Fo.face(q.n, q.b, q.i) && q.n : !Fo.hasShx(st.f) && st.f, st.b && !Fo.hasShx(st.b) && st.b].filter(Boolean); note.textContent = miss.length && Fo.table() ? CAD.t('Máy không có phông này, chữ vẽ bằng phông thay thế') + ': ' + miss.join(', ') : q && Fo.noAcad(st.f) ? CAD.t('AutoCAD không cho dùng phông này làm kiểu chữ: bản vẽ mở ở AutoCAD có thể hiện phông khác') : '';
        };
        const dir = h('select', {}, h('option', { value: 0 }, 'Không'), h('option', { value: 1 }, 'Có')); dir.addEventListener('change', () => { st.fl = dir.value === '1' ? (st.fl || 0) | 4 : (st.fl || 0) & ~4; });
        const dirOn = (n) => { // chỉ phông nét có hướng dọc; phông đang nạp: xét lại sau
          if (n && !dir.isConnected) return; const s = st, c = CAD.SHX ? CAD.SHX.canVert(s) : false; if (c === false && chg) s.fl = (s.fl || 0) & ~4; // chỉ bỏ cờ khi người dùng đổi phông
          dir.disabled = c === false; dir.value = (s.fl || 0) & 4 ? '1' : '0';
          dir.title = CAD.t(c === false ? 'Phông này không viết dọc được: cần phông nét SHX có hướng dọc (vd txt, romans, simplex)' : 'Chữ chạy từ trên xuống, ký tự vẫn đứng thẳng; áp dụng cho mọi chữ dùng kiểu này'); if (c === null && (n || 0) < 20) setTimeout(() => dirOn((n || 0) + 1), 150);
        };
        grid.append(h('div', { class: 'field' }, h('label', {}, 'Phông chữ'), font.el), h('div', { class: 'field' }, h('label', {}, 'Dáng chữ'), sty), h('div', { class: 'field' }, h('label', {}, 'Phông lớn (SHX)'), big.el),
          num('h', 'Chiều cao (0 = hỏi)', 0), num('wf', 'Hệ số rộng', 0.01), num('ob', 'Góc nghiêng (độ)', -85), gen(2, 'Chữ soi gương'), gen(4, 'Chữ lộn ngược'), h('div', { class: 'field' }, h('label', {}, 'Chữ viết dọc'), dir), note); face(); dirOn();
        const fix = /^standard$/i.test(st.n) || st.n.includes('|') || !!app.doc.edit, o = from.get(st); ren.disabled = fix; del.disabled = fix || st.n === cur || o === cur || (!!o && used.has(o.toUpperCase())); del.title = CAD.t(del.disabled ? 'Không xoá được: kiểu Standard, kiểu hiện hành, kiểu của tham chiếu ngoài hoặc kiểu đang có đối tượng dùng' : 'Xoá kiểu đang chọn');
      };
      pick.addEventListener('change', () => { st = work.find((t) => t.n === pick.value) || st; build(); });
      const nn = h('input', { type: 'text', placeholder: CAD.t('Tên kiểu mới') });
      const add = h('button', { class: 'btn', style: 'white-space:nowrap;flex:none', onclick: () => {
        const n = newName(); if (!n) return;
        st = Object.assign({}, st, { n }); work.push(st); nn.value = ''; fill(); build();
      } }, 'Tạo mới');
      const newName = (self) => { // tên mới hợp lệ, chưa có
        const n = nn.value.trim(), no = !n ? 'Nhập tên kiểu vào ô bên trái' : !/^[^<>/\\":;?*|,=`]{1,255}$/.test(n) ? 'Tên kiểu không hợp lệ' : work.some((t) => t !== self && t.n.toUpperCase() === n.toUpperCase()) ? 'Đã có kiểu chữ này' : ''; nn.setCustomValidity(CAD.t(no)); if (no) { nn.reportValidity(); return null; } return n;
      }; nn.addEventListener('input', () => nn.setCustomValidity(''));
      const ren = h('button', { class: 'btn', style: 'white-space:nowrap;flex:none', title: CAD.t('Đổi tên kiểu đang chọn thành tên ở ô bên trái; chữ đang dùng kiểu đổi theo'), onclick: () => { const n = newName(st); if (!n) return; st.n = n; nn.value = ''; fill(); build(); } }, 'Đổi tên');
      const del = h('button', { class: 'btn', style: 'white-space:nowrap;flex:none', onclick: () => { const i = work.indexOf(st); if (i < 0 || del.disabled) return; work.splice(i, 1); st = work[Math.max(0, i - 1)]; fill(); build(); pv.upd(); } }, 'Xoá');
      const pv = this.sampleBox(grid, (q) => { Y.setTexts(q, work.map((t) => Object.assign({}, t)), st.n); q.add(Y.applyText(q, { type: 'text', p: { x: 0, y: 0 }, h: 10, rot: 0, text: (st.fl || 0) & 4 ? 'Ab12' : 'AaBbGgYy Ăâđơư 0123 Ø±°', layer: '0', color: 'BYLAYER', lt: 'BYLAYER', lw: -1 }, true)); }, 84);
      pick.addEventListener('change', pv.upd); fill(); build(); pv.upd();
      const body = h('div', {}, h('div', { class: 'field' }, h('label', {}, 'Tên kiểu'), pick), h('div', { class: 'field', style: 'display:flex;gap:6px' }, nn, add, ren, del), pv.el,
        h('div', { class: 'cat', style: 'margin:6px 0;color:var(--muted)' }, CAD.t('Áp dụng: lưu các kiểu và đặt kiểu đang chọn làm hiện hành (★). Chữ mới dùng kiểu hiện hành.')), grid);
      this.modal('Kiểu chữ (STYLE)', body, [['Huỷ'], ['Áp dụng', () => { app.commit('STYLE', () => { const M = new Map(); for (const t of work) { const o = from.get(t); if (o && o !== t.n) M.set(o.toUpperCase(), t.n); } Y.renameTexts(app.doc, M); Y.setTexts(app.doc, work, st.n); }); }, true]]);
      if (app.scanFonts) app.scanFonts().then((r) => { if (r && grid.isConnected && !grid.contains(document.activeElement)) { build(); pv.upd(); } }); // phông vừa cài thêm
    }

    /** Thiết lập OVERKILL; o: thiết lập đang dùng (sửa khi bấm OK), run(): chạy */
    overkillDialog(ids, o, run) {
      const app = this.app, O = CAD.Overkill,
        tol = h('input', { type: 'number', step: 'any', min: 0, value: o.tol }), chk = (on, lbl, css) => { const i = h('input', { type: 'checkbox' }); i.checked = !!on; return { i, el: h('label', { class: 'chk', style: 'margin:5px 0;' + (css || '') }, i, h('span', {}, lbl)) }; };
      const NM = { Color: 'Màu', LAyer: 'Layer', Ltype: 'Kiểu đường', ltScale: 'Tỉ lệ kiểu đường', LWeight: 'Bề dày nét', TRansparency: 'Độ trong suốt' }, P = Object.keys(O.PROPS).map((k) => [k, chk(o.ignore.includes(k), NM[k])]);
      const C = { pl: chk(o.pl, 'Dọn đa tuyến và xét từng cạnh của nó'), keep: chk(o.keep, 'Giữ nguyên đa tuyến, không cắt hay kéo dài', 'margin-left:20px'), part: chk(o.part, 'Gộp đoạn thẳng, cung, cung elip, spline chồng nhau một phần'), end: chk(o.end, 'Gộp các đoạn nối tiếp nhau'), assoc: chk(o.assoc, 'Giữ đối tượng đang được mặt cắt, ràng buộc liên kết') };
      const info = h('div', { class: 'muted', style: 'margin-top:8px;min-height:18px' }), get = () => { const v = parseFloat(tol.value); return v >= 0 ? { tol: v, ignore: P.filter(([, c]) => c.i.checked).map(([k]) => k), ...Object.fromEntries(Object.entries(C).map(([k, c]) => [k, c.i.checked])) } : null; };
      const show = () => { C.keep.i.disabled = !C.pl.i.checked; const v = get(); if (!v) { info.textContent = CAD.t('Dung sai không được âm.'); return; } if (ids.length > 5000) { info.textContent = CAD.t(`Đã chọn ${ids.length} đối tượng.`); return; } const r = O.run(ids.map((id) => app.doc.get(id)).filter(Boolean), v, app.doc); info.textContent = CAD.t(`Đã chọn ${ids.length} đối tượng: ${r.dup} trùng, ${r.over} đoạn chồng hoặc nối tiếp.`); };
      const cat = (t) => h('div', { class: 'cat', style: 'margin:10px 0 4px;color:var(--muted)' }, t), body = h('div', { style: 'min-width:400px' }, h('div', { class: 'field' }, h('label', {}, 'Dung sai'), tol), cat('Bỏ qua thuộc tính khi so sánh'), h('div', { class: 'grid2' }, ...P.map(([, c]) => c.el)), cat('Tuỳ chọn'), ...['pl', 'keep', 'part', 'end', 'assoc'].map((k) => C[k].el), info);
      body.addEventListener('change', show); show();
      this.modal('Xoá đối tượng trùng (OVERKILL)', body, [['Huỷ'], ['OK', () => { const v = get(); if (!v) { tol.focus(); return false; } Object.assign(o, v); setTimeout(run, 0); }, true]]);
    }
    /** Soạn nội dung chữ của MLEADER */
    mleaderText(e) {
      const app = this.app, d = app.doc, t = CAD.MLeader.editOf(e, d); if (!t || !d.isEditable(e)) { if (t) app.print('Đối tượng nằm trên layer bị khoá.', 'err'); return; }
      this.mtextDialog({ e: t, isNew: true, done: () => { app.commit('MTEDIT', () => { d.touch(e); CAD.MLeader.setText(e, t); }); this.refreshAll(); } });
    }
    /** Hộp kiểu đường dẫn nhiều nhánh (MLEADERSTYLE) */
    mleaderStyleDialog() {
      const app = this.app, d = app.doc, ML = CAD.MLeader, cur = ML.find(d).n, work = ML.list(d).map((s) => Object.assign(JSON.parse(JSON.stringify(s)), { F: Object.assign({}, ML.DEF, s.F) })); let st = work.find((s) => s.n === cur) || work[0];
      const pick = h('select', { 'data-noi18n': true }), grid = h('div', { class: 'grid2' }), fill = () => { pick.innerHTML = ''; for (const s of work) pick.append(h('option', { value: s.n }, s.n + (s.n === cur ? ' ★' : ''))); pick.value = st.n; };
      const build = () => {
        const F = st.F, fld = (l, i) => h('div', { class: 'field' }, h('label', {}, l), i), num = (c, l, min) => { const i = h('input', { type: 'number', step: 'any', value: +(+F[c]).toFixed(6) }); i.addEventListener('change', () => { const v = parseFloat(i.value); if (v > min || (v === min && min === 0 && c !== 45 && c !== 142)) F[c] = v; else i.value = F[c]; }); return fld(l, i); };
        const sel = (l, v, L, set) => { const i = h('select', {}, ...L.map(([k, t]) => h('option', { value: k }, t))); if (!L.some(([k]) => String(k) === String(v))) i.append(h('option', { value: v }, String(v))); i.value = String(v); i.addEventListener('change', () => set(i.value)); return fld(l, i); }, n = (c) => (v) => { F[c] = +v; };
        const att = [[0, 'Đỉnh dòng đầu'], [1, 'Giữa dòng đầu'], [2, 'Giữa cả khung chữ'], [3, 'Giữa dòng cuối'], [4, 'Đáy dòng cuối'], [5, 'Gạch dưới dòng cuối'], [6, 'Gạch dưới dòng đầu']], blk = Object.values(d.blocks).filter((b) => b && !/^[*_]/.test(b.name) && !b.xref).map((b) => [b.name, b.name]); grid.innerHTML = '';
        grid.append(sel('Loại đường dẫn', F[173], [[1, 'Thẳng'], [2, 'Đường cong'], [0, 'Không vẽ']], n(173)), sel('Ký hiệu đầu', st.ah || 'closed', [['closed', 'Mũi tên đặc (Cơ khí)'], ...CAD.E.Arrows.list], (v) => { if (v === 'closed') delete st.ah; else st.ah = v; }), num(44, 'Cỡ mũi tên', 0), sel('Đoạn ngang', F[291] ? 1 : 0, [[1, 'Có'], [0, 'Không']], n(291)), num(43, 'Dài đoạn ngang', 0), num(42, 'Khe tới nội dung', 0),
          sel('Loại nội dung', F[170], [[2, 'Chữ nhiều dòng'], ...(blk.length ? [[1, 'Khối']] : []), [0, 'Không có']], (v) => { F[170] = +v; if (+v === 1 && !st.cb) st.cb = blk[0][0]; build(); }));
        if (F[170] === 1) grid.append(sel('Khối', st.cb || '', blk, (v) => { st.cb = v; })); else grid.append(sel('Kiểu chữ', st.ts || 'Standard', CAD.Syms.textList(d).map((t) => [t.n, t.n]), (v) => { st.ts = v; }), num(45, 'Cao chữ', 0), sel('Nối bên trái chữ', F[174], att, n(174)), sel('Nối bên phải chữ', F[178], att, n(178)), sel('Khung quanh chữ', F[292] ? 1 : 0, [[0, 'Không'], [1, 'Có']], n(292)));
        grid.append(num(142, 'Tỉ lệ tổng', 0), num(143, 'Khe ngắt (DIMBREAK)', 0), num(90, 'Số điểm tối đa (0: không giới hạn)', 0), ...[[40, 'Góc đoạn đầu'], [41, 'Góc đoạn thứ hai']].map(([c, l]) => { const k = ML.angNo(F[c]); return sel(l, k, [[0, 'Góc bất kỳ'], [12, 'Nằm ngang'], ...[1, 2, 3, 4, ...(k === 5 ? [5] : []), 6].map((v) => [v, v * 15 + '°'])], (v) => { F[c] = +v * Math.PI / 12; }); }));
      };
      pick.addEventListener('change', () => { st = work.find((s) => s.n === pick.value) || st; build(); }); const nn = h('input', { type: 'text', placeholder: CAD.t('Tên kiểu mới') }), add = h('button', { class: 'btn', style: 'white-space:nowrap;flex:none', onclick: () => {
        const n = nn.value.trim(); if (!n) return; if (!CAD.Commands.BNAME.test(n)) { app.print('Tên không hợp lệ.', 'err'); return; } if (work.some((s) => s.n.toUpperCase() === n.toUpperCase())) { app.print(CAD.t('Đã có kiểu đường dẫn') + ` "${n}".`, 'err'); return; } st = Object.assign(JSON.parse(JSON.stringify(st)), { n }); delete st.d; work.push(st); nn.value = ''; fill(); build(); } }, 'Tạo mới');
      fill(); build(); const body = h('div', {}, h('div', { class: 'field' }, h('label', {}, 'Tên kiểu'), pick), h('div', { class: 'field', style: 'display:flex;gap:6px' }, nn, add), h('div', { class: 'cat', style: 'margin:6px 0;color:var(--muted)' }, CAD.t('Áp dụng: lưu các kiểu và đặt kiểu đang chọn làm hiện hành (★). Đường dẫn dùng kiểu đã sửa được cập nhật theo.')), grid);
      this.modal('Kiểu đường dẫn nhiều nhánh (MLEADERSTYLE)', body, [['Huỷ'], ['Áp dụng', () => { app.commit('MLEADERSTYLE', () => ML.setStyles(d, work, st.n)); this.refreshAll(); }, true]]);
    }

    helpDialog() {
      const list = h('div', { class: 'helpList' });
      const C = CAD.Commands;
      for (const [name, c] of Object.entries(C.COMMANDS)) {
        const al = Object.entries(C.ALIASES).filter(([a, n]) => n === name && a !== name).map(([a]) => a);
        list.append(h('div', { html: `<b>${name}</b>${al.length ? `<i>(${al.join(', ')})</i> ` : ''}${esc(c.desc)}` }));
      }
      const tips = h('div', { style: 'margin-top:10px;color:var(--muted);font-size:12px;line-height:1.6', html:
        '<b>Nhập toạ độ:</b> <code>x,y</code> tuyệt đối · <code>@dx,dy</code> tương đối · <code>@d&lt;góc</code> cực tương đối · <code>d&lt;góc</code> cực tuyệt đối · gõ một số = khoảng cách theo hướng con trỏ.<br>' +
        '<b>Phím:</b> Enter/Space = xác nhận / lặp lệnh · Esc = huỷ · Delete = xoá.<br>' +
        `<b>Phím tắt:</b> ${CAD.Keys.all(this.app.opt.keys).map(([c, a]) => `<span data-noi18n>${esc(CAD.Keys.show(c))} ${esc(CAD.t(CAD.Keys.ACTS[a] || a.replace('!', '')))}</span>`).join(' · ')}. <span>Đổi bằng lệnh SHORTCUTS.</span><br>` +
        '<b>Chuột:</b> lăn = thu phóng · giữ nút giữa = kéo · nhấp đúp nút giữa = Zoom Extents · kéo trái→phải = cửa sổ chọn, phải→trái = chọn cắt ngang · nhấp phải = Enter.' });
      this.modal('Danh sách lệnh', h('div', {}, list, tips));
    }
  }

  CAD.UI = UI; CAD.h = h;
})(globalThis.CAD = globalThis.CAD || {});
