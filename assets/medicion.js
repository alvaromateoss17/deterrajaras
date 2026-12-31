/* Medición de contactos en GA4 (G-63GRF9EDSL) vía el Google tag que carga GTM.
 *
 * El contenedor GTM-KB2NCDN9 no tiene etiquetas para eventos propios: hay que
 * enviarlos con gtag('event', …), no con dataLayer.push({ event: … }).
 * No se crea page_view a mano. No se envían nombres, correos, teléfonos,
 * mensajes ni importes.
 *
 * Solo mide si:
 *   - el host es deterrajaras.es / www.deterrajaras.es, o hay depuración
 *     (localStorage dtj_debug=1 o ?dtj_debug=1);
 *   - el visitante aceptó las cookies de analítica y no las ha retirado;
 *   - la ruta no es /vista-previa ni /camada-detalle.
 */
(function () {
    'use strict';

    var ID_GA4 = 'G-63GRF9EDSL';
    var d = document;
    var w = window;

    w.dataLayer = w.dataLayer || [];
    if (typeof w.gtag !== 'function') {
        w.gtag = function () { w.dataLayer.push(arguments); };
    }

    var vistos = { breed: false, litter: false };

    function depuracion() {
        try {
            if (w.localStorage && w.localStorage.getItem('dtj_debug') === '1') return true;
        } catch (e) { /* almacenamiento no disponible */ }
        try {
            return new URLSearchParams(w.location.search).get('dtj_debug') === '1';
        } catch (e2) {
            return false;
        }
    }

    function hostPermitido() {
        var host = (w.location && w.location.hostname) || '';
        if (host === 'deterrajaras.es' || host === 'www.deterrajaras.es') return true;
        return depuracion();
    }

    function rutaActual() {
        var ruta = (w.location && w.location.pathname) || '/';
        ruta = ruta.replace(/\.html$/i, '');
        if (ruta.length > 1) ruta = ruta.replace(/\/+$/, '');
        if (ruta === '/index') return '/';
        return ruta || '/';
    }

    function rutaExcluida() {
        var ruta = rutaActual();
        return ruta === '/vista-previa' || ruta === '/camada-detalle';
    }

    function analiticaPermitida() {
        if (typeof w.dtjAnaliticaPermitida === 'function') return !!w.dtjAnaliticaPermitida();
        try {
            var guardado = JSON.parse(w.localStorage.getItem('deterrajaras:cookies'));
            return !!(guardado && guardado.valor === 'si');
        } catch (e) {
            return false;
        }
    }

    function puedeMedir() {
        if (!hostPermitido() || rutaExcluida()) return false;
        if (w['ga-disable-' + ID_GA4]) return false;
        return analiticaPermitida();
    }

    function paginaTipo(ruta) {
        if (ruta === '/' || ruta === '/index') return 'home';
        if (ruta === '/caniche-toy' || ruta === '/schnauzer-mini') return 'breed';
        if (ruta === '/camadas') return 'litter_list';
        if (/^\/camadas\/[^/]+$/.test(ruta)) return 'litter';
        if (ruta === '/caniche-toy-extremadura' || ruta === '/schnauzer-mini-extremadura' ||
            ruta === '/criadero-caceres' || ruta === '/cachorros-madrid') return 'local';
        if (ruta === '/blog' || ruta.indexOf('/blog/') === 0) return 'blog';
        if (ruta === '/test-raza') return 'quiz';
        return 'other';
    }

    function razaDeTexto(texto) {
        var t = String(texto || '').toLowerCase();
        var caniche = /caniche|poodle/.test(t);
        var schnauzer = /schnauzer/.test(t);
        if (caniche && !schnauzer) return 'caniche_toy';
        if (schnauzer && !caniche) return 'schnauzer_mini';
        return '';
    }

    function razaDePagina(ruta) {
        return razaDeTexto(ruta) || 'general';
    }

    function camadaId(ruta) {
        var m = /^\/camadas\/([^/]+)$/.exec(ruta);
        return m ? m[1] : '';
    }

    function estadoCamada() {
        var caja = d.getElementById('detalleContent');
        if (caja && caja.getAttribute('data-litter-status')) return caja.getAttribute('data-litter-status');
        var badge = d.querySelector('#detalleContent .reservas-badge, .reservas-badge');
        return badge ? String(badge.textContent || '').replace(/\s+/g, ' ').trim() : '';
    }

    function razaDeCamada() {
        var caja = d.getElementById('detalleContent');
        if (caja && caja.getAttribute('data-breed')) return caja.getAttribute('data-breed');
        var bloques = d.querySelectorAll('#detalleContent .info-block');
        for (var i = 0; i < bloques.length; i++) {
            var etiqueta = bloques[i].querySelector('.info-label, .reservas-info-label');
            var valor = bloques[i].querySelector('.info-value, .reservas-info-value');
            if (etiqueta && /raza/i.test(etiqueta.textContent || '') && valor) {
                var raza = razaDeTexto(valor.textContent);
                if (raza) return raza;
            }
        }
        return razaDeTexto(rutaActual());
    }

    function ubicacion(el) {
        if (!el || !el.closest) return 'content';
        if (el.closest('.hd-wa')) return 'header';
        if (el.closest('.hd-wa-m')) return 'header_mobile';
        if (el.closest('#menu-movil')) return 'mobile_menu';
        if (el.closest('.wa-float')) return 'floating';
        if (el.closest('.hero-ctas')) return 'hero';
        if (el.closest('.sidebar-cta')) return 'sidebar';
        if (el.closest('.cta-btns')) return 'blog_cta';
        if (el.closest('#contacto')) return 'contact';
        if (el.closest('.result-ctas')) return 'quiz_result';
        if (el.closest('footer, .ft')) return 'footer';
        if (el.closest('.cta-wa, .reservas-btn, .reservas-cta, #detalleContent') || paginaTipo(rutaActual()) === 'litter') {
            return 'litter';
        }
        return 'content';
    }

    function razaDeClic(enlace, ruta) {
        var propio = razaDeTexto((enlace && (enlace.getAttribute('href') || '')) + ' ' + (enlace && enlace.textContent));
        if (propio) return propio;
        if (paginaTipo(ruta) === 'litter') return razaDeCamada() || razaDePagina(ruta);
        return razaDePagina(ruta);
    }

    function paramsComunes(enlace) {
        var ruta = rutaActual();
        var params = {
            link_location: enlace ? ubicacion(enlace) : 'content',
            page_path: ruta,
            page_type: paginaTipo(ruta),
            breed: enlace ? razaDeClic(enlace, ruta) : (paginaTipo(ruta) === 'litter' ? (razaDeCamada() || razaDePagina(ruta)) : razaDePagina(ruta))
        };
        var camada = camadaId(ruta);
        if (!camada) {
            var caja = d.getElementById('detalleContent');
            if (caja && caja.getAttribute('data-litter')) camada = caja.getAttribute('data-litter');
            else if (caja && caja.getAttribute('data-slug')) camada = caja.getAttribute('data-slug');
        }
        if (camada && paginaTipo(ruta) === 'litter') params.litter_id = camada;
        return params;
    }

    var PROHIBIDOS = /^(name|nombre|email|correo|phone|telefono|tel|message|mensaje|value|precio|price)$/i;

    function limpiar(params) {
        var limpio = {};
        if (!params) return limpio;
        Object.keys(params).forEach(function (clave) {
            if (PROHIBIDOS.test(clave)) return;
            var valor = params[clave];
            if (valor == null || valor === '') return;
            if (typeof valor === 'string' && (/@/.test(valor) || /^\+?\d[\d\s.-]{7,}$/.test(valor))) return;
            limpio[clave] = valor;
        });
        return limpio;
    }

    function dtjMedir(nombre, params, enlace) {
        if (!nombre || !puedeMedir()) return false;
        var datos = paramsComunes(enlace || null);
        var extra = limpiar(params);
        Object.keys(extra).forEach(function (clave) { datos[clave] = extra[clave]; });
        datos.send_to = ID_GA4;
        w.gtag('event', nombre, datos);
        return true;
    }
    w.dtjMedir = dtjMedir;

    function hrefDe(enlace) {
        return (enlace.getAttribute('href') || '').trim();
    }

    function esWhatsApp(href) {
        var h = href.toLowerCase();
        return h.indexOf('https://wa.me/') === 0 || h.indexOf('http://wa.me/') === 0 ||
            h.indexOf('wa.me/') === 0 ||
            h.indexOf('api.whatsapp.com') !== -1 ||
            h.indexOf('web.whatsapp.com') !== -1 ||
            h.indexOf('whatsapp:') === 0;
    }

    function textoWhatsApp(href) {
        try {
            var u = new URL(href, w.location.href);
            return decodeURIComponent(u.searchParams.get('text') || '');
        } catch (e) {
            var m = /[?&]text=([^&]*)/.exec(href);
            if (!m) return '';
            try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e2) { return m[1]; }
        }
    }

    function intentoContacto(enlace, href) {
        var blob = (
            (enlace.className || '') + ' ' +
            (enlace.getAttribute('title') || '') + ' ' +
            (enlace.textContent || '') + ' ' +
            textoWhatsApp(href)
        ).toLowerCase();
        if (/reserv/.test(blob)) return 'reservation';
        if (/entrega|env[ií]o|envio/.test(blob)) return 'delivery';
        if (/disponib|informaci[oó]n|informacion|interesa/.test(blob)) return 'availability';
        return 'general';
    }

    function destinoInterno(href) {
        try {
            var u = new URL(href, w.location.href);
            if (u.origin !== w.location.origin &&
                u.hostname !== 'deterrajaras.es' &&
                u.hostname !== 'www.deterrajaras.es') return null;
            var ruta = u.pathname.replace(/\.html$/i, '');
            if (ruta.length > 1) ruta = ruta.replace(/\/+$/, '');
            return { path: ruta || '/', hash: u.hash || '' };
        } catch (e) {
            return null;
        }
    }

    function esCta(dest) {
        if (!dest) return false;
        if (dest.path === '/' && dest.hash === '#contacto') return true;
        if (dest.path === '/camadas' && (!dest.hash || dest.hash === '#lista-espera')) return true;
        if (dest.hash === '#lista-espera') return true;
        return false;
    }

    function urlCta(dest) {
        if (dest.hash === '#contacto' || dest.hash === '#lista-espera') return dest.path + dest.hash;
        return dest.path;
    }

    function redSocial(href) {
        var h = href.toLowerCase();
        if (h.indexOf('instagram.com') !== -1) return 'instagram';
        if (h.indexOf('tiktok.com') !== -1) return 'tiktok';
        return '';
    }

    function alClic(e) {
        var objetivo = e.target;
        if (!objetivo || !objetivo.closest) return;
        var enlace = objetivo.closest('a[href]');
        if (!enlace) return;
        var href = hrefDe(enlace);
        if (!href) return;

        if (esWhatsApp(href)) {
            dtjMedir('click_whatsapp', { contact_intent: intentoContacto(enlace, href) }, enlace);
            return;
        }
        if (/^tel:/i.test(href)) {
            dtjMedir('click_tel', {}, enlace);
            return;
        }
        if (/^mailto:/i.test(href)) {
            dtjMedir('click_email', {}, enlace);
            return;
        }
        var red = redSocial(href);
        if (red) {
            dtjMedir('click_social', { social_network: red }, enlace);
            return;
        }
        var dest = destinoInterno(href);
        if (esCta(dest)) {
            dtjMedir('click_cta', { link_url: urlCta(dest) }, enlace);
        }
    }

    d.addEventListener('click', alClic, true);
    d.addEventListener('auxclick', alClic, true);

    function enviarVistas() {
        if (!puedeMedir()) return;
        var ruta = rutaActual();
        if (!vistos.breed && (ruta === '/caniche-toy' || ruta === '/schnauzer-mini' ||
            ruta === '/caniche-toy-extremadura' || ruta === '/schnauzer-mini-extremadura')) {
            vistos.breed = true;
            dtjMedir('view_breed', { breed: razaDePagina(ruta) });
        }
        if (!vistos.litter && paginaTipo(ruta) === 'litter') {
            vistos.litter = true;
            var extra = { litter_id: camadaId(ruta) };
            var estado = estadoCamada();
            if (estado) extra.litter_status = estado;
            var raza = razaDeCamada();
            if (raza) extra.breed = raza;
            dtjMedir('view_litter', extra);
        }
    }

    d.addEventListener('dtj:consentimiento', function () {
        enviarVistas();
    });

    if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', enviarVistas);
    else enviarVistas();
})();
