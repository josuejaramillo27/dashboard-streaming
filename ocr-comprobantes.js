// ocr-comprobantes.js - Motor OCR en navegador con Tesseract.js v5 adaptado a Panel A.G.C.
import { getApps, getApp } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getFirestore, collection, query, where, getDocs } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

const TESSERACT_CDN_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";

const MESES_ES = {
    ene: 0, enero: 0,
    feb: 1, febrero: 1,
    mar: 2, marzo: 2,
    abr: 3, abril: 3,
    may: 4, mayo: 4,
    jun: 5, junio: 5,
    jul: 6, julio: 6,
    ago: 7, agosto: 7,
    sep: 8, sept: 8, septiembre: 8, set: 8, setiembre: 8,
    oct: 9, octubre: 9,
    nov: 10, noviembre: 10,
    dic: 11, diciembre: 11
};

const pad2 = n => String(n).padStart(2, '0');

export function normalizarTextoSinTildes(str) {
    return String(str ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

export function fechaHoyLimaISO(ms = Date.now()) {
    const d = new Date(ms);
    try {
        const partes = new Intl.DateTimeFormat('es-PE', {
            timeZone: 'America/Lima',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(d);
        let y = '', m = '', day = '';
        partes.forEach(p => {
            if (p.type === 'year') y = p.value;
            if (p.type === 'month') m = p.value;
            if (p.type === 'day') day = p.value;
        });
        if (y && m && day) return `${y}-${m}-${day}`;
    } catch (e) { }
    const utcLima = new Date(ms - 5 * 60 * 60 * 1000);
    return `${utcLima.getUTCFullYear()}-${pad2(utcLima.getUTCMonth() + 1)}-${pad2(utcLima.getUTCDate())}`;
}

function esMonedaPeruana(currencyRaw) {
    const c = String(currencyRaw || 'S/').trim();
    if (!c) return true;
    return /^(s\s*\/\s*\.?|pen)$/i.test(c);
}

/**
 * Normaliza los métodos de pago manuales configurados en datosVendedor.paymentMethods
 * ([{ bank, number, holder, qrUrl }]), priorizando metodoSeleccionadoIdx si el cliente eligió uno.
 */
export function normalizarMetodosPagoVendedor(datosVendedor = {}, metodoSeleccionadoIdx = null) {
    const rawMethods = Array.isArray(datosVendedor?.paymentMethods) ? datosVendedor.paymentMethods : [];
    const billeteras = [];
    const destinatarios = [];

    const registrarBilletera = (bankRaw) => {
        const clean = String(bankRaw || '').trim();
        if (!clean) return;
        const norm = normalizarTextoSinTildes(clean);
        let matched = false;
        if (norm.includes('yape')) { billeteras.push('Yape'); matched = true; }
        if (norm.includes('plin')) { billeteras.push('Plin'); matched = true; }
        if (norm.includes('dale')) { billeteras.push('Dale'); matched = true; }
        if (norm.includes('lemon')) { billeteras.push('Lemon'); matched = true; }
        if (norm.includes('bcp')) { billeteras.push('BCP'); matched = true; }
        if (norm.includes('bbva')) { billeteras.push('BBVA'); matched = true; }
        if (norm.includes('interbank')) { billeteras.push('Interbank'); matched = true; }
        if (norm.includes('scotiabank')) { billeteras.push('Scotiabank'); matched = true; }
        if (norm.includes('bim')) { billeteras.push('BIM'); matched = true; }
        if (norm.includes('tunki')) { billeteras.push('Tunki'); matched = true; }
        if (norm.includes('agora')) { billeteras.push('Agora'); matched = true; }
        if (!matched) {
            billeteras.push(clean);
        }
    };

    const metodosValidos = rawMethods
        .map((m, idx) => ({
            idx,
            bank: String(m?.bank || '').trim(),
            number: String(m?.number || '').trim(),
            holder: String(m?.holder || '').trim(),
            qrUrl: String(m?.qrUrl || '').trim()
        }))
        .filter(m => m.bank || m.number || m.holder);

    const idxSel = (metodoSeleccionadoIdx !== null && metodoSeleccionadoIdx !== undefined && metodoSeleccionadoIdx !== '')
        ? Number(metodoSeleccionadoIdx)
        : null;

    const ordenados = [...metodosValidos];
    if (idxSel !== null && Number.isFinite(idxSel)) {
        ordenados.sort((a, b) => (a.idx === idxSel ? -1 : b.idx === idxSel ? 1 : 0));
    }

    ordenados.forEach(m => {
        registrarBilletera(m.bank);
        const telDigitos = m.number.replace(/\D/g, '');
        if (telDigitos.length >= 3 || m.holder) {
            destinatarios.push({
                idx: m.idx,
                bank: m.bank,
                number: telDigitos,
                rawNumber: m.number,
                holder: m.holder,
                esSeleccionado: idxSel !== null && m.idx === idxSel
            });
        }
    });

    return {
        billeteras: [...new Set(billeteras)],
        destinatarios,
        metodos: ordenados,
        metodoSeleccionado: ordenados.find(m => idxSel !== null && m.idx === idxSel) || null
    };
}

/**
 * Elimina bloques de "CÓDIGO DE SEGURIDAD" (ej. casillas "2 1 7" o "2\n1\n7" en Yape)
 * sin afectar el "Nro. / Código de operación" ni otros campos reales.
 */
function eliminarBloqueCodigoSeguridad(texto) {
    const lineas = String(texto || '').split(/\r?\n/);
    const resultado = [];
    let saltarDigitosSeguridad = 0;

    for (let i = 0; i < lineas.length; i++) {
        const raw = lineas[i];
        const trim = raw.trim();
        const norm = normalizarTextoSinTildes(trim);

        if (/c[o0]d(?:igo|\.?)\s+de\s+seguridad/i.test(norm)) {
            saltarDigitosSeguridad = 3;
            continue;
        }

        if (saltarDigitosSeguridad > 0) {
            if (!trim) continue;
            if (/(?:operaci[o06e]n|destino|celular|origen|fecha|monto|(?:s|5|\$)\s*\/|20\d{2})/i.test(norm)) {
                saltarDigitosSeguridad = 0;
            } else if (/^(?:[\[\(\|]?\s*\d\s*[\]\)\|]?\s*){1,4}$/.test(trim)) {
                const cantDig = (trim.match(/\d/g) || []).length;
                saltarDigitosSeguridad = cantDig >= 3 ? 0 : (saltarDigitosSeguridad - 1);
                continue;
            } else {
                saltarDigitosSeguridad = 0;
            }
        }

        // Ignorar también líneas sueltas de 3 casillas separadas por espacio tipo "2 1 7"
        if (/^\d[ \t]+\d[ \t]+\d$/.test(trim)) {
            continue;
        }

        resultado.push(raw);
    }

    return resultado.join('\n');
}

/**
 * 1. Limpieza anti-trampas:
 * - Corta y descarta todo el texto que aparezca a partir de "Más en Yape".
 * - Ignora bloques de "CÓDIGO DE SEGURIDAD" (ej. "2 1 7") y cualquier línea con "Comisión".
 */
export function limpiarTextoAntiTrampas(textoCrudo) {
    let texto = String(textoCrudo || '');
    const matchMasYape = texto.match(/m[aá]s\s+en\s+yape/i);
    if (matchMasYape && typeof matchMasYape.index === 'number') {
        texto = texto.slice(0, matchMasYape.index);
    }

    texto = eliminarBloqueCodigoSeguridad(texto);

    const lineasFiltradas = texto
        .split(/\r?\n/)
        .filter(linea => !/comisi[oó0]n/i.test(linea));

    return lineasFiltradas.join('\n').trim();
}

function parseMontoPeruano(rawNumero) {
    let s = String(rawNumero || '').trim();
    if (!s) return NaN;

    // Normalizar espacios alrededor de puntos/comas (ej. "12 . 14" -> "12.14", "12, 14" -> "12,14")
    s = s.replace(/\s*([.,])\s*/g, '$1').replace(/[.,]+$/g, '').trim();
    if (!s) return NaN;

    // Si hay espacio separando enteros y 2 decimales (ej. "12 14" por pérdida del punto decimal)
    if (/^\d{1,5}\s+\d{2}$/.test(s)) {
        return parseFloat(s.replace(/\s+/, '.'));
    }

    // Colapsar separadores repetidos contiguos (ej. "12..14" -> "12.14")
    s = s.replace(/\.{2,}/g, '.').replace(/,{2,}/g, ',');

    if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(s)) {
        // Miles con coma y decimal opcional con punto: "1,250.50"
        s = s.replace(/,/g, '');
    } else if (/^\d{1,3}(\.\d{3})+(,\d{1,2})$/.test(s)) {
        // Miles con punto y decimal con coma: "1.250,50"
        s = s.replace(/\./g, '').replace(',', '.');
    } else if (/^\d+,\d{1,2}$/.test(s)) {
        // Decimal europeo/OCR con coma: "12,14"
        s = s.replace(',', '.');
    } else if (/^\d+\.\d{1,2}$/.test(s)) {
        // Decimal estándar con punto: "12.14"
    } else if (/^[\d.,]+$/.test(s)) {
        const lastDot = s.lastIndexOf('.');
        const lastComma = s.lastIndexOf(',');
        const lastSep = Math.max(lastDot, lastComma);
        if (lastSep !== -1) {
            const decPart = s.slice(lastSep + 1);
            const intPart = s.slice(0, lastSep).replace(/[.,]/g, '');
            if (decPart.length === 1 || decPart.length === 2) {
                s = `${intPart}.${decPart}`;
            } else {
                s = s.replace(/,/g, '');
            }
        }
    } else {
        return NaN;
    }

    const parsed = parseFloat(s);
    return Number.isFinite(parsed) ? parsed : NaN;
}

function normalizarOcrCerosMonto(texto) {
    let out = String(texto || '');
    for (let pass = 0; pass < 2; pass++) {
        out = out
            .replace(/(\d)[Oo]/g, '$10')
            .replace(/[Oo](\d)/g, '0$1')
            .replace(/(\d[.,])[Oo]+/g, (m, p1) => p1 + '0'.repeat(m.length - p1.length));
    }
    return out;
}

function extraerCandidatoLineaMonto(linea) {
    const cleanLine = String(linea || '').trim();
    if (!cleanLine || /^\d[ \t]+\d[ \t]+\d$/.test(cleanLine) || /seguridad/i.test(cleanLine)) return null;
    const mCtx = cleanLine.match(/^(?:(?:[Ss$]\s*[\/|!lI.]?|5\s*[\/|!])\s*|[^\d\w\n\r]{1,3}\s*)?(\d+(?:[ \t]*[.,][ \t]*\d{3})+(?:[ \t]*[.,][ \t]*\d{1,2})?|\d+[ \t]*[.,][ \t]*\d{1,2}|\d{1,5}[ \t]+\d{2}(?![\d:\/-])|\d+)\s*$/);
    if (!mCtx) return null;
    const valCtx = parseMontoPeruano(mCtx[1]);
    return (Number.isFinite(valCtx) && valCtx > 0 && valCtx < 100000) ? valCtx : null;
}

function intentarRescatarDecimalSinPunto(rawToken, valorLeido, esperadoNum) {
    if (esperadoNum === null || !Number.isFinite(esperadoNum)) return null;
    // Solo aplica si el monto esperado tiene centavos (decimales reales)
    if (Math.abs(esperadoNum - Math.round(esperadoNum)) < 0.001) return null;
    const tokenTrim = String(rawToken || '').trim();
    // Si la captura traía punto o coma explícito (ej. "1,214" o "1214.00"), NO alterar
    if (!/^\d{3,6}$/.test(tokenTrim)) return null;
    const esperadoEnCentavos = Math.round(esperadoNum * 100);
    if (valorLeido === esperadoEnCentavos) {
        return Number((valorLeido / 100).toFixed(2));
    }
    return null;
}

/**
 * 2. Extracción de Monto:
 * - Normaliza errores de OCR O/0 pegados a dígitos (ej. 2O -> 20, 1O.5O -> 10.50).
 * - Detecta montos precedidos por S/, S/. o PEN (con fallback contextual para Yape/Plin).
 * - Preserva decimales aun con espacios o segmentación defectuosa (ej. "12 . 14", "12, 14", "12 14").
 * - Compara numéricamente (Math.abs(montoLeido - montoEsperado) < 0.01).
 */
export function extraerMonto(textoLimpio, montoEsperado = null, monedaVendedor = 'S/') {
    const textoSinSeguridad = eliminarBloqueCodigoSeguridad(textoLimpio);
    const textoNormMonto = normalizarOcrCerosMonto(textoSinSeguridad)
        .replace(/(\d)[ \t]*\r?\n[ \t]*([.,][ \t]*\d{1,2})/g, '$1$2')
        .replace(/(\d[.,])[ \t]*\r?\n[ \t]*(\d{1,2})(?![\d:])/g, '$1$2');
    const peruano = esMonedaPeruana(monedaVendedor);
    const numPattern = '(\\d+(?:[ \\t]*[.,][ \\t]*\\d{3})+(?:[ \\t]*[.,][ \\t]*\\d{1,2})?|\\d+[ \\t]*[.,][ \\t]*\\d{1,2}|\\d{1,5}[ \\t]+\\d{2}(?![\\d:\\/-])|\\d+)(?![\\d:])';
    // Evitar que prefijoPeru consuma el dígito '1' (o '5' sin barra) en montos como "S 12", "S/ 12" o "S12"
    const prefijoConBarra = '(?:(?:S|s|5|\\$)\\s*(?:\\/|\\||!)\\s*\\.?|(?:S|s)\\s*(?:l|I)\\s*\\.?|PEN)(?:[ \\t]*\\r?\\n[ \\t]*|[ \\t]*)';
    const prefijoSinBarra = '(?:S|s|\\$)\\s*\\.?(?:[ \\t]*\\r?\\n[ \\t]*|[ \\t]+)|(?:S|s|\\$)(?=\\d{1,4}(?:[.,]\\d{1,2})?(?:$|\\s))';
    const prefijoPeru = `(?:${prefijoConBarra}|${prefijoSinBarra})`;
    const regexMonto = peruano
        ? new RegExp(`(?:^|[^\\w])${prefijoPeru}${numPattern}`, 'gi')
        : new RegExp(`(?:^|[^\\w])(?:${prefijoPeru}|(?:USD|USDT|COP|MXN|ARS|CLP|EUR|Bs\\.?|RD\\$|US\\$|\\$|€|₡|B\\/\\.)(?:[ \\t]*\\r?\\n[ \\t]*|[ \\t]*))${numPattern}`, 'gi');

    const esperadoNum = montoEsperado !== null && montoEsperado !== undefined && montoEsperado !== ''
        ? Number(montoEsperado)
        : null;

    const candidatos = [];
    const tokensBrutos = [];
    let match;

    while ((match = regexMonto.exec(textoNormMonto)) !== null) {
        const rawMatch = match[1];
        const valor = parseMontoPeruano(rawMatch);
        if (Number.isFinite(valor) && valor > 0 && valor < 1000000) {
            candidatos.push(valor);
            tokensBrutos.push({ raw: rawMatch, val: valor });
        }
    }

    // Fallback contextual para Yape/Plin si la regex con prefijo no encontró candidatos
    if (candidatos.length === 0) {
        const lineas = textoNormMonto.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

        // A) Líneas posteriores a encabezados de pago exitoso
        for (let i = 0; i < lineas.length; i++) {
            if (/(?:¡?\s*yapeaste!?|yapeo\s+exitoso|¡?\s*plineaste!?|¡?\s*pline[oó](?:\s+exitoso)?!?|enviaste|pago\s+exitoso)/i.test(lineas[i])) {
                for (let j = i + 1; j <= Math.min(i + 3, lineas.length - 1); j++) {
                    const val = extraerCandidatoLineaMonto(lineas[j]);
                    if (val !== null) {
                        candidatos.push(val);
                        tokensBrutos.push({ raw: lineas[j], val });
                    }
                }
                break;
            }
        }

        // B) Hasta 2 líneas inmediatamente anteriores a la fecha o al nombre del titular
        if (candidatos.length === 0) {
            const regexFechaLinea = /(?:\d{1,2}\s*(?:de\s+)?(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)|(?:\d{1,2}[\/\-]){2}20\d{2})/i;
            const regexTitularLinea = /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ*.]{0,20}(?:\s+[A-ZÁÉÍÓÚÑa-záéíóúñ*.]{1,20}){1,5}$/;
            const palabrasExcluidas = /\b(yape|yapeaste|plin|plineaste|plineo|destino|origen|operacion|celular|comision|enviaste|enviado|exitoso|pago|interbank)\b/i;

            for (let i = 1; i < lineas.length; i++) {
                const esFecha = regexFechaLinea.test(lineas[i]);
                const esTitular = regexTitularLinea.test(lineas[i]) && !palabrasExcluidas.test(normalizarTextoSinTildes(lineas[i]));
                if (esFecha || esTitular) {
                    for (let j = Math.max(0, i - 2); j < i; j++) {
                        const val = extraerCandidatoLineaMonto(lineas[j]);
                        if (val !== null) {
                            candidatos.push(val);
                            tokensBrutos.push({ raw: lineas[j], val });
                        }
                    }
                    if (candidatos.length > 0) break;
                }
            }
        }
    }

    // Rescate si el OCR omitió el punto decimal en montos con centavos (ej. "12.14" leído como "1214")
    for (const item of tokensBrutos) {
        const rescatado = intentarRescatarDecimalSinPunto(item.raw, item.val, esperadoNum);
        if (rescatado !== null && !candidatos.some(c => Math.abs(c - rescatado) < 0.001)) {
            candidatos.push(rescatado);
        }
    }

    let montoLeido = candidatos.length > 0 ? candidatos[0] : null;
    let montoCoincide = false;

    if (esperadoNum !== null && Number.isFinite(esperadoNum)) {
        const coincidencia = candidatos.find(m => Math.abs(m - esperadoNum) < 0.01);
        if (coincidencia !== undefined) {
            montoLeido = coincidencia;
            montoCoincide = true;
        } else if (montoLeido !== null) {
            montoCoincide = Math.abs(montoLeido - esperadoNum) < 0.01;
        }
    }

    return {
        montoLeido,
        candidatos,
        montoCoincide
    };
}

/**
 * 3. Extracción de Destino (Yape, Plin, Lemon u otros bancos explícitos en destino):
 * - Busca junto a Destino, Entidad de destino, "Enviado a ... - <Entidad>" (ej. Interbank "953 066 853 - Yape" / "Plin"),
 *   línea independiente en mayúsculas (YAPE / PLIN en BCP), o encabezado nativo ("Plineo exitoso", "¡Yapeaste!").
 */
export function extraerDestino(textoLimpio) {
    const texto = String(textoLimpio || '');
    const textoSinTildes = normalizarTextoSinTildes(texto);
    const entidadesPattern = 'yape|plin|plineo|dale|lemon|bcp|bbva|interbank|scotiabank|bim|tunki|agora';
    const regexEntidad = new RegExp(`\\b(${entidadesPattern})\\b`, 'i');
    const regexGuionEntidad = new RegExp(`[-–—~|•·]\\s*(${entidadesPattern})\\b`, 'i');
    const regexTelefonoGuionEntidad = new RegExp(`(?:\\+?\\d[\\d\\s.*•·]{4,16}\\d|[*•·xX]{2,}[\\s.*•·xX]*\\d{3})\\s*[-–—~|•·]\\s*(${entidadesPattern})\\b`, 'i');

    const normalizarDestino = v => {
        if (!v) return null;
        const norm = normalizarTextoSinTildes(v);
        if (norm.includes('plin') || norm.includes('plineo')) return 'Plin';
        if (norm.includes('yape')) return 'Yape';
        if (norm.includes('dale')) return 'Dale';
        if (norm.includes('lemon')) return 'Lemon';
        if (norm.includes('bcp')) return 'BCP';
        if (norm.includes('bbva')) return 'BBVA';
        if (norm.includes('interbank')) return 'Interbank';
        if (norm.includes('scotiabank')) return 'Scotiabank';
        if (norm.includes('bim')) return 'BIM';
        if (norm.includes('tunki')) return 'Tunki';
        if (norm.includes('agora')) return 'Agora';
        const clean = String(v).trim();
        return clean ? clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase() : null;
    };

    const lineas = texto.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const lineasNorm = lineas.map(l => normalizarTextoSinTildes(l));
    let tuvoCampoDestinoExplicito = false;

    // Prioridad 1: Etiqueta explícita "Destino" o "Entidad de destino" (misma línea o siguiente línea)
    const regexDestinoMismaLinea = new RegExp(`(?:entidad\\s+de\\s+|billetera\\s+de\\s+|cuenta\\s+de\\s+)?destino\\s*[:\\-]?\\s*(?:[^\\n]*?\\b(${entidadesPattern})\\b|\\r?\\n\\s*(${entidadesPattern})\\b)`, 'i');
    const matchDirecto = textoSinTildes.match(regexDestinoMismaLinea);
    if (matchDirecto) {
        return normalizarDestino(matchDirecto[1] || matchDirecto[2]);
    }

    // Prioridad 2: Buscar dentro de las siguientes líneas después de "Destino" (sin confundir con "origen")
    for (let i = 0; i < lineas.length; i++) {
        if (/(?:entidad\s+de\s+|billetera\s+de\s+)?destino\b/i.test(lineasNorm[i]) && !/origen/i.test(lineasNorm[i])) {
            tuvoCampoDestinoExplicito = true;

            // Si en la misma línea después de "Destino:" hay un texto de entidad distinto (ej. "Destino: Dale")
            const postLabel = lineasNorm[i].replace(/^.*?(?:entidad\s+de\s+|billetera\s+de\s+|cuenta\s+de\s+)?destino\s*[:\-]?\s*/i, '').trim();
            if (postLabel) {
                const mPost = postLabel.match(regexEntidad);
                if (mPost) return normalizarDestino(mPost[1]);
                if (/^[a-z]{2,20}$/i.test(postLabel)) {
                    return normalizarDestino(postLabel);
                }
            }

            for (let j = i + 1; j < Math.min(i + 4, lineas.length); j++) {
                const m = lineasNorm[j].match(regexEntidad);
                if (m) return normalizarDestino(m[1]);
            }

            // Si había un valor alfabético limpio inmediatamente debajo de "Destino"
            if (i + 1 < lineas.length && /^[a-zA-ZáéíóúÁÉÍÓÚñÑ]{2,20}$/.test(lineas[i + 1]) && !/^(celular|numero|nro|monto|fecha|hora|operacion)$/i.test(lineasNorm[i + 1])) {
                return normalizarDestino(lineas[i + 1]);
            }
        }
    }

    // Prioridad 2B: Bloque "Enviado a ... - <Entidad>" (Interbank "Plineo exitoso": ej. "953 066 853 - Yape" / "Plin")
    for (let i = 0; i < lineasNorm.length; i++) {
        const ln = lineasNorm[i];
        if (/\benviado\s+a\b/i.test(ln) && !/enviado\s+desde|origen/i.test(ln)) {
            const ventanaEnviado = lineasNorm.slice(i, Math.min(i + 5, lineasNorm.length));
            // 1) Coincidencia explícita con guion/separador "- <Entidad>" en la misma línea o siguientes
            for (let k = 0; k < ventanaEnviado.length; k++) {
                const cand = ventanaEnviado[k];
                if (k > 0 && /\b(?:origen|enviado\s+desde|cuenta\s+cargo|comision|cod(?:igo)?\s+de|operac)\b/i.test(cand)) break;
                const mGuion = cand.match(regexGuionEntidad);
                if (mGuion) return normalizarDestino(mGuion[1]);
            }
            // 2) Coincidencia si el OCR omitió el guion junto al celular o en las líneas del destinatario (ej. "953 066 853 Yape")
            for (let k = 0; k < ventanaEnviado.length; k++) {
                const cand = k === 0 ? ventanaEnviado[0].replace(/^.*?\benviado\s+a\s*[:\-]?\s*/i, '') : ventanaEnviado[k];
                if (k > 0 && /\b(?:origen|enviado\s+desde|cuenta\s+cargo|comision|cod(?:igo)?\s+de|operac)\b/i.test(cand)) break;
                const mEnt = cand.match(regexEntidad);
                if (mEnt) return normalizarDestino(mEnt[1]);
            }
        }
    }

    // Prioridad 2C: Línea explícita "<celular/máscara> - <Entidad>" aunque el OCR no haya leído "Enviado a"
    for (let i = 0; i < lineasNorm.length; i++) {
        const prev = i > 0 ? lineasNorm[i - 1] : '';
        if (/\b(?:origen|enviado\s+desde|cuenta\s+de\s+origen|cuenta\s+cargo)\b/i.test(lineasNorm[i]) || /\b(?:origen|enviado\s+desde|cuenta\s+de\s+origen|cuenta\s+cargo)\b/i.test(prev)) {
            continue;
        }
        const mTelEnt = lineasNorm[i].match(regexTelefonoGuionEntidad);
        if (mTelEnt) {
            return normalizarDestino(mTelEnt[1]);
        }
    }

    // Índice del encabezado nativo ("Plineo exitoso", "Yapeaste", etc.) para no confundir el logo superior del banco emisor (ej. "Interbank") con el destino
    const idxHeaderPago = lineasNorm.findIndex(ln => /(?:yapeaste|yapeo\s+exitoso|plineaste|plineo(?:\s+exitoso)?|enviado\s+a)/i.test(ln));
    const esLogoBancoEmisorSuperior = (idx, valNorm) => {
        if (idxHeaderPago <= 0 || idx >= idxHeaderPago) return false;
        return /^(interbank|bcp|bbva|scotiabank)$/.test(valNorm);
    };

    // Prioridad 3: Línea independiente en mayúsculas o exacta (YAPE / PLIN / DALE / LEMON / etc.)
    const regexLineaExactaUpper = new RegExp(`^(${entidadesPattern.toUpperCase()})$`);
    for (let i = 0; i < lineas.length; i++) {
        const l = lineas[i];
        if (regexLineaExactaUpper.test(l) && !esLogoBancoEmisorSuperior(i, lineasNorm[i])) {
            const anterior = i > 0 ? lineasNorm[i - 1] : '';
            if (!/origen|enviado\s+desde|cuenta\s+de\s+origen/i.test(anterior)) {
                return normalizarDestino(l);
            }
        }
    }
    const regexLineaExacta = new RegExp(`^(${entidadesPattern})$`, 'i');
    for (let i = 0; i < lineas.length; i++) {
        const l = lineas[i];
        if (regexLineaExacta.test(l) && !esLogoBancoEmisorSuperior(i, lineasNorm[i])) {
            const anterior = i > 0 ? lineasNorm[i - 1] : '';
            if (!/origen|enviado\s+desde|cuenta\s+de\s+origen/i.test(anterior)) {
                return normalizarDestino(l);
            }
        }
    }

    // Prioridad 4: Constancia nativa SOLO si NO existía ningún campo explícito "Destino"
    if (!tuvoCampoDestinoExplicito) {
        const tieneHeaderPlineo = /\b(?:plineo\s+exitoso|plineaste|plineo)\b/i.test(textoSinTildes);
        const tieneHeaderYape = /\b(?:yapeaste|yapeo\s+exitoso)\b/i.test(textoSinTildes);
        const tieneYape = tieneHeaderYape || /\byape\b/i.test(textoSinTildes);
        const tienePlin = tieneHeaderPlineo || /\bplin\b/i.test(textoSinTildes);

        if (tieneHeaderPlineo && !tieneYape) return 'Plin';
        if (tieneHeaderYape && !tienePlin) return 'Yape';
        if (tieneYape && !tienePlin) return 'Yape';
        if (tienePlin && !tieneYape) return 'Plin';
        if (tieneHeaderPlineo) return 'Plin';
        if (tieneHeaderYape) return 'Yape';
    }

    return null;
}

/**
 * 4. Extracción de Código de Operación:
 * - Cadena alfanumérica de 6 a 32 caracteres junto o en líneas siguientes a "Código de" / "operación"
 * - Soporta etiquetas partidas en 2 líneas ("Código de" / "operación" en Interbank), columnas intercaladas,
 *   7-8 dígitos de Yape/BCP/Interbank, 12 alfanuméricos de BBVA (43D0DC69D39E) y 28 dígitos de Lemon.
 */
export function extraerCodigoOperacion(textoLimpio) {
    const texto = String(textoLimpio || '');
    const lineasRaw = texto.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const lineasNorm = lineasRaw.map(l => normalizarTextoSinTildes(l));

    const regexOperacionLinea = /(?:n[°ºo.]*\s*(?:de\s*)?|nro\.?\s*(?:de\s*)?|cod(?:igo|\.?)\s*(?:de\s*)?)?operac[i1l|][o06ea]n\b/i;
    const regexCodigoDeLinea = /\bcod(?:igo|\.?)\s+de\b/i;
    const regexSoloEtiquetaOp = /^(?:operac[i1l|][o06ea]n)\s*[:.\-]?$/i;
    const regexLineaNoCodigo = /(?:\benviado\s+a\b|\bdestino\b|\borigen\b|[-–—]\s*(?:yape|plin|bcp|bbva|interbank|scotiabank)|\b(?:a|p)\.?\s*m\.?\b|(?:s|5|\$)\s*\/)/i;

    const extraerTokenCodigoDeLinea = (rawLine, normLine) => {
        if (!rawLine || regexLineaNoCodigo.test(normLine)) return null;
        const cleanCandidate = rawLine
            .replace(/^.*?(?:n[°ºo.]*\s*(?:de\s*)?|nro\.?\s*(?:de\s*)?|c[oó0]d(?:igo|\.?)\s*(?:de\s*)?)?operac[ií1l|][oóéè06ea]n\s*[:.\-]?\s*/i, '')
            .replace(/^.*?c[oó0]d(?:igo|\.?)\s+de\s*[:.\-]?\s*/i, '')
            .trim();
        if (!cleanCandidate || /^(?:operac[ií1l|][oóéè06ea]n|seguridad|gratis)\s*[:.\-]?$/i.test(normalizarTextoSinTildes(cleanCandidate))) {
            return null;
        }
        // Si es puramente numérico partido en 2 bloques por espacio OCR (ej. "0492 8174"), unirlo (evitando celulares de 9 dígitos 9xx xxx xxx)
        if (/^\d{3,6}[ \t]+\d{3,6}$/.test(cleanCandidate)) {
            const unido = cleanCandidate.replace(/\s+/g, '');
            if (unido.length >= 6 && unido.length <= 12 && !(unido.length === 9 && unido.startsWith('9'))) {
                return unido;
            }
        }
        const m = cleanCandidate.match(/\b(?=[A-Z0-9]*\d)[A-Z0-9]{6,32}\b/i);
        return m ? m[0].toUpperCase() : null;
    };

    for (let i = 0; i < lineasNorm.length; i++) {
        const ln = lineasNorm[i];
        if (/seguridad/i.test(ln)) continue;

        const tieneOp = regexOperacionLinea.test(ln);
        const tieneCodigoDeSeguidoDeOp = !tieneOp
            && regexCodigoDeLinea.test(ln)
            && (
                (i + 1 < lineasNorm.length && regexOperacionLinea.test(lineasNorm[i + 1]))
                || (i + 2 < lineasNorm.length && regexOperacionLinea.test(lineasNorm[i + 2]))
            );

        if (!tieneOp && !tieneCodigoDeSeguidoDeOp) continue;

        // 1) Misma línea (ej. "Código de operación: 04928174" o 2 columnas "Código de 04928174" + siguiente línea "operación")
        const tokMisma = extraerTokenCodigoDeLinea(lineasRaw[i], ln);
        if (tokMisma) return tokMisma;

        // 2) Siguientes líneas inmediatas (saltando la continuación "operación" si la etiqueta venía partida en 2 líneas)
        const candidatosPost = [];
        for (let j = i + 1; j < Math.min(i + 5, lineasRaw.length); j++) {
            if (/seguridad/i.test(lineasNorm[j])) break;
            if (regexSoloEtiquetaOp.test(lineasNorm[j])) continue;
            candidatosPost.push({ raw: lineasRaw[j], norm: lineasNorm[j] });
        }

        if (candidatosPost.length >= 2 && /^\d{10,27}$/.test(candidatosPost[0].raw) && /^\d{1,18}$/.test(candidatosPost[1].raw)) {
            const combinado = candidatosPost[0].raw + candidatosPost[1].raw;
            if (combinado.length >= 6 && combinado.length <= 32) {
                return combinado.toUpperCase();
            }
        }

        for (const cand of candidatosPost) {
            const tok = extraerTokenCodigoDeLinea(cand.raw, cand.norm);
            if (tok) return tok;
        }
    }

    return null;
}

/**
 * 5. Extracción de Fecha y Hora Peruana (4 formatos principales + variantes OCR y salto de línea en Interbank)
 */
export function extraerFechaHoraPeruana(textoLimpio) {
    const textoNorm = normalizarTextoSinTildes(textoLimpio);
    const sepFechaHora = '(?:a\\s+las\\s+|(?:[ \\t]*\\r?\\n[ \\t]*(?:hora\\s*[:\\-]?\\s*)?)|[^\\d\\n\\r]{1,10})';

    const regexMes = new RegExp(`(?:(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo),?\\s+)?(\\d{1,2})\\s*(?:de\\s+)?(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:t(?:iembre)?)?|set(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)\\.?\\s*(?:del?\\s+)?(20\\d{2})\\s*${sepFechaHora}(\\d{1,2})\\s*:\\s*(\\d{2})(?:\\s*:\\s*\\d{2})?\\s*(a\\.?\\s*m\\.?|p\\.?\\s*m\\.?|hs?\\.?)?`, 'i');

    const match = textoNorm.match(regexMes);
    let dia, mesIdx, anio, hora, minuto, sufijo, rawMatch;

    if (match) {
        dia = parseInt(match[1], 10);
        const mesToken = match[2].replace(/\./g, '').toLowerCase();
        mesIdx = MESES_ES[mesToken] ?? MESES_ES[mesToken.slice(0, 3)];
        anio = parseInt(match[3], 10);
        hora = parseInt(match[4], 10);
        minuto = parseInt(match[5], 10);
        sufijo = match[6] ? match[6].replace(/\s+/g, '').toLowerCase() : '';
        rawMatch = match[0];
    } else {
        // Fallback numérico: DD/MM/YYYY - HH:MM (am/pm/h/hs), tolerando íconos OCR o salto de línea entre año y hora
        const regexNum = new RegExp(`(\\d{1,2})[\\/\\-](\\d{1,2})[\\/\\-](20\\d{2})\\s*${sepFechaHora}(\\d{1,2})\\s*:\\s*(\\d{2})(?:\\s*:\\s*\\d{2})?\\s*(a\\.?\\s*m\\.?|p\\.?\\s*m\\.?|hs?\\.?)?`, 'i');
        const mNum = textoNorm.match(regexNum);
        if (!mNum) return null;
        dia = parseInt(mNum[1], 10);
        mesIdx = parseInt(mNum[2], 10) - 1;
        anio = parseInt(mNum[3], 10);
        hora = parseInt(mNum[4], 10);
        minuto = parseInt(mNum[5], 10);
        sufijo = mNum[6] ? mNum[6].replace(/\s+/g, '').toLowerCase() : '';
        rawMatch = mNum[0];
    }

    if (!Number.isFinite(dia) || !Number.isFinite(mesIdx) || mesIdx < 0 || mesIdx > 11 || !Number.isFinite(anio)) {
        return null;
    }

    if (sufijo.startsWith('p')) {
        if (hora < 12) hora += 12;
    } else if (sufijo.startsWith('a')) {
        if (hora === 12) hora = 0;
    }

    if (hora < 0 || hora > 23 || minuto < 0 || minuto > 59 || dia < 1 || dia > 31) {
        return null;
    }

    const fechaStr = `${anio}-${pad2(mesIdx + 1)}-${pad2(dia)}`;
    const horaStr = `${pad2(hora)}:${pad2(minuto)}`;
    const timestampLima = new Date(`${fechaStr}T${horaStr}:00-05:00`).getTime();
    if (!Number.isFinite(timestampLima)) return null;

    return {
        fechaStr,
        horaStr,
        timestamp: timestampLima,
        rawMatch
    };
}

function formatearFechaBonitaISO(isoStr) {
    const parts = String(isoStr || '').split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return isoStr;
}

/**
 * Validación de fecha y hora del comprobante (hoy en America/Lima, máx 240 min antigüedad, no futuro > 5 min)
 */
export function validarFechaHoraPago(fechaHoraParsed, ahoraMs = Date.now()) {
    if (!fechaHoraParsed) {
        return {
            fechaHoraValida: false,
            motivo: 'Fecha y hora: no se pudieron leer en la captura.',
            esDeHoy: false,
            antiguedadMin: null
        };
    }

    const hoyLima = fechaHoyLimaISO(ahoraMs);
    const esDeHoy = fechaHoraParsed.fechaStr === hoyLima;
    if (!esDeHoy) {
        const fechaBonita = formatearFechaBonitaISO(fechaHoraParsed.fechaStr);
        const hoyBonito = formatearFechaBonitaISO(hoyLima);
        return {
            fechaHoraValida: false,
            motivo: `Fecha distinta: la captura es del ${fechaBonita} (hoy es ${hoyBonito}).`,
            esDeHoy: false,
            antiguedadMin: Math.round((ahoraMs - fechaHoraParsed.timestamp) / 60000)
        };
    }

    const diffMin = (ahoraMs - fechaHoraParsed.timestamp) / 60000;
    if (diffMin > 240) {
        return {
            fechaHoraValida: false,
            motivo: `Hora antigua: el pago fue hace ${Math.round(diffMin)} min (máximo 240 min).`,
            esDeHoy: true,
            antiguedadMin: Math.round(diffMin)
        };
    }

    if (diffMin < -5) {
        return {
            fechaHoraValida: false,
            motivo: 'Hora inválida: la hora del comprobante figura en el futuro respecto al reloj actual.',
            esDeHoy: true,
            antiguedadMin: Math.round(diffMin)
        };
    }

    return {
        fechaHoraValida: true,
        motivo: '',
        esDeHoy: true,
        antiguedadMin: Math.round(diffMin)
    };
}

/**
 * 6. Doble Candado de Destinatario (Celular y Titular) contra todos los métodos activos de datosVendedor.paymentMethods
 */
export function verificarDestinatario(textoLimpio, datosVendedor = {}, opts = {}) {
    const infoMetodos = normalizarMetodosPagoVendedor(datosVendedor, opts.metodoSeleccionadoIdx ?? null);
    const listaDestinatarios = [...infoMetodos.destinatarios];

    // Respaldo legacy si no hubiera paymentMethods con number/holder
    if (listaDestinatarios.length === 0) {
        const telLegacy = String(datosVendedor?.telefonoPago || datosVendedor?.phone || '').replace(/\D/g, '');
        const titLegacy = String(datosVendedor?.titularPago || datosVendedor?.name || '').trim();
        if (telLegacy.length >= 3 || titLegacy) {
            listaDestinatarios.push({ number: telLegacy, holder: titLegacy });
        }
    }

    let textoParaCelular = String(textoLimpio || '');
    if (opts.nroOperacion) {
        textoParaCelular = textoParaCelular.replace(new RegExp(opts.nroOperacion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
    }
    if (opts.fechaRawMatch) {
        const escDate = opts.fechaRawMatch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        textoParaCelular = textoParaCelular.replace(new RegExp(escDate, 'gi'), ' ');
    }
    const lineasCelular = textoParaCelular.split(/\r?\n/).map(l => l.replace(/[\s.*•·°\-_+]+/g, ''));

    const ocrNormClean = normalizarTextoSinTildes(textoLimpio)
        .replace(/[*•·._\-]+/g, ' ')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    // Versión con iniciales sueltas colapsadas (ej. "josue a jaramillo m" -> "josue jaramillo")
    const ocrSinIniciales = ocrNormClean
        .split(' ')
        .filter(tok => tok.length > 1 || /\d/.test(tok))
        .join(' ');
    const conectoresNombre = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'san', 'sta', 'sto']);
    const escapeReg = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    let celularCoincide = false;
    let nombreCoincide = false;

    for (const dest of listaDestinatarios) {
        const telefonoPago = String(dest.number || '').replace(/\D/g, '');
        const titularPago = String(dest.holder || '').trim();

        // A) Candado Celular / Cuenta: últimos 3 dígitos
        if (!celularCoincide && telefonoPago.length >= 3) {
            const ultimos3 = telefonoPago.slice(-3);
            if (lineasCelular.some(compacto => compacto.includes(ultimos3))) {
                celularCoincide = true;
            }
        }

        // B) Candado Titular: normaliza segundos nombres e iniciales intermedias/finales (ej. "Josue A Jaramillo M")
        if (!nombreCoincide && titularPago) {
            const titularNorm = normalizarTextoSinTildes(titularPago)
                .replace(/[*•·._\-]+/g, ' ')
                .replace(/[^a-z0-9\s]/g, ' ');
            const palabrasRaw = titularNorm
                .split(/\s+/)
                .filter(w => w && !conectoresNombre.has(w));
            const palabrasPlenas = palabrasRaw.filter(w => w.length >= 2);

            if (palabrasPlenas.length === 1 && palabrasRaw.length === 1) {
                const unico = palabrasPlenas[0];
                nombreCoincide = new RegExp(`(?:^|\\s)${escapeReg(unico)}(?:$|\\s)`).test(ocrNormClean);
            } else if (palabrasPlenas.length >= 2) {
                const primerNombre = palabrasPlenas[0];
                let indiceNombreUsado = -1;

                if (new RegExp(`(?:^|\\s)${escapeReg(primerNombre)}(?:$|\\s)`).test(ocrNormClean)) {
                    indiceNombreUsado = 0;
                } else if (
                    palabrasPlenas.length >= 3
                    && new RegExp(`(?:^|\\s)${escapeReg(primerNombre[0])}\\s+${escapeReg(palabrasPlenas[1])}(?:$|\\s)`).test(ocrNormClean)
                ) {
                    // Caso donde el primer nombre aparece como inicial y el segundo nombre completo (ej. "M Fernanda Lopez")
                    indiceNombreUsado = 1;
                }

                if (indiceNombreUsado !== -1) {
                    const restantes = palabrasPlenas.filter((_, idx) => idx !== indiceNombreUsado);
                    // Coincidencia de al menos 3 letras iniciales del apellido (ignorando iniciales de 1 letra como "A" o "M")
                    nombreCoincide = restantes.some(palabra => {
                        const prefijo = palabra.slice(0, Math.min(3, palabra.length));
                        const regPref = new RegExp(`(?:^|\\s)${escapeReg(prefijo)}[a-z0-9]*`);
                        return regPref.test(ocrSinIniciales) || regPref.test(ocrNormClean);
                    });

                    // Respaldo cuando el titular tiene 2 palabras (ej. "Josue Alberto" o apellido abreviado "Josue J.") y la captura abrevia la segunda a su inicial exacta inmediatamente después del nombre
                    if (!nombreCoincide && palabrasPlenas.length === 2 && indiceNombreUsado === 0) {
                        const inicialSegunda = palabrasPlenas[1][0];
                        nombreCoincide = new RegExp(`(?:^|\\s)${escapeReg(primerNombre)}\\s+${escapeReg(inicialSegunda)}(?:$|\\s)`).test(ocrNormClean);
                    }
                }
            } else if (palabrasPlenas.length === 1 && palabrasRaw.length >= 2) {
                // Titular configurado con inicial + apellido (ej. "J. Jaramillo" vs captura "Josue A Jaramillo M")
                const palabraPlena = palabrasPlenas[0];
                const prefijoPlena = palabraPlena.slice(0, Math.min(3, palabraPlena.length));
                if (palabrasRaw[0].length === 1 && palabrasRaw[0] !== palabraPlena) {
                    const ini = palabrasRaw[0];
                    nombreCoincide = new RegExp(`(?:^|\\s)${escapeReg(ini)}[a-z0-9]*\\s+(?:[a-z]\\s+)*${escapeReg(prefijoPlena)}[a-z0-9]*`).test(ocrNormClean);
                } else {
                    const iniFin = palabrasRaw[palabrasRaw.length - 1];
                    nombreCoincide = new RegExp(`(?:^|\\s)${escapeReg(palabraPlena)}\\s+${escapeReg(iniFin)}[a-z0-9]*`).test(ocrNormClean);
                }
            }
        }

        if (celularCoincide && nombreCoincide) break;
    }

    return {
        celularCoincide,
        nombreCoincide,
        destinatarioCoincide: celularCoincide || nombreCoincide,
        telefonoConfigurado: listaDestinatarios.some(d => (d.number || '').replace(/\D/g, '').length >= 3),
        titularConfigurado: listaDestinatarios.some(d => String(d.holder || '').trim().length > 0)
    };
}

function destinoCoincideConBanco(destinoDetectado, bankStr) {
    if (!destinoDetectado || !bankStr) return false;
    const destNorm = normalizarTextoSinTildes(destinoDetectado);
    const bankNorm = normalizarTextoSinTildes(bankStr);
    if (bankNorm === destNorm || bankNorm.includes(destNorm)) return true;
    const tokens = bankNorm.split(/[,/|&\-+\s]+/).filter(Boolean);
    return tokens.some(tok => tok === destNorm || (tok.length >= 3 && destNorm.includes(tok)));
}

/**
 * Evalúa las reglas puras del semáforo sobre el texto OCR (sin Firestore ni Tesseract)
 */
export function extraerYValidarTextoOCR(textoCrudo, datosPedido = {}, datosVendedor = {}, ahoraMs = Date.now(), options = {}) {
    const textoLimpio = limpiarTextoAntiTrampas(textoCrudo);
    console.log('[OCR] Texto limpio detectado:', textoLimpio);
    const montoEsperado = datosPedido?.montoEsperado ?? datosPedido?.montoATransferir ?? datosPedido?.precioTotal ?? datosPedido?.precio ?? null;
    const monedaVendedor = datosVendedor?.currency || datosPedido?.moneda || 'S/';
    const esPeru = esMonedaPeruana(monedaVendedor);
    const metodoSeleccionadoIdx = options?.metodoSeleccionadoIdx ?? datosPedido?.metodoSeleccionadoIdx ?? null;

    const { montoLeido, montoCoincide } = extraerMonto(textoLimpio, montoEsperado, monedaVendedor);
    const destino = extraerDestino(textoLimpio);
    const nroOperacion = extraerCodigoOperacion(textoLimpio);
    const fechaHoraParsed = extraerFechaHoraPeruana(textoLimpio);
    const valFecha = validarFechaHoraPago(fechaHoraParsed, ahoraMs);
    const valDest = verificarDestinatario(textoLimpio, datosVendedor, {
        nroOperacion,
        fechaRawMatch: fechaHoraParsed?.rawMatch,
        metodoSeleccionadoIdx
    });

    const infoMetodos = normalizarMetodosPagoVendedor(datosVendedor, metodoSeleccionadoIdx);
    const metodosPermitidos = infoMetodos.billeteras;
    const metodosLower = metodosPermitidos.map(m => m.toLowerCase());
    const metodoSel = datosPedido?.metodoSeleccionado || infoMetodos.metodoSeleccionado || null;

    const destinoPermitido = !destino
        || metodosLower.length === 0
        || infoMetodos.metodos.some(m => destinoCoincideConBanco(destino, m.bank))
        || metodosLower.includes(destino.toLowerCase());

    let destinoCoincideSeleccion = true;
    if (destino && metodoSel && metodoSel.bank) {
        destinoCoincideSeleccion = destinoCoincideConBanco(destino, metodoSel.bank);
    }

    const erroresDetallados = [];
    const faltantes = [];

    // 1. Monto
    if (montoLeido === null) {
        erroresDetallados.push('Monto: no se pudo leer en la captura.');
        faltantes.push('el monto');
    } else if (montoEsperado !== null && !montoCoincide) {
        const monedaLbl = esPeru ? 'S/' : monedaVendedor;
        erroresDetallados.push(`Monto distinto: se leyó ${monedaLbl} ${montoLeido.toFixed(2)} y el pedido es ${monedaLbl} ${Number(montoEsperado).toFixed(2)}.`);
        faltantes.push(`el monto esperado (leído ${monedaLbl} ${montoLeido.toFixed(2)}, esperado ${monedaLbl} ${Number(montoEsperado).toFixed(2)})`);
    }

    // 2. Destino (vs métodos de tienda y vs método seleccionado en #pmSelectDropdown)
    if (esPeru && destino && metodosLower.length > 0 && !destinoPermitido) {
        erroresDetallados.push(`Destino no aceptado: esta tienda solo recibe ${metodosPermitidos.join('/')}, pero la captura indica "${destino}".`);
        faltantes.push('destino incompatible');
    } else if (destino && metodoSel && metodoSel.bank && !destinoCoincideSeleccion) {
        erroresDetallados.push(`Destino distinto: elegiste "${metodoSel.bank}", pero tu captura indica destino "${destino}".`);
        faltantes.push(`destino seleccionado (${metodoSel.bank})`);
    } else if (esPeru && !destino && metodosLower.length > 0) {
        erroresDetallados.push('Destino: no se pudo detectar la billetera o banco destino.');
        faltantes.push('la billetera o banco destino');
    }

    // 3. Fecha y hora
    if (!valFecha.fechaHoraValida) {
        erroresDetallados.push(valFecha.motivo || 'Fecha y hora: no se pudieron validar.');
        faltantes.push(valFecha.motivo || 'la fecha u hora');
    }

    // 4. Titular / Celular
    if ((valDest.telefonoConfigurado || valDest.titularConfigurado) && !valDest.destinatarioCoincide) {
        erroresDetallados.push('Titular/Celular: no coincide con los datos del vendedor.');
        faltantes.push('el nombre o celular del titular');
    }

    // 5. N° de operación
    if (!nroOperacion) {
        erroresDetallados.push('N° de operación: no se pudo detectar.');
        faltantes.push('el código de operación');
    }

    // Nota de moneda extranjera cuando todos los campos pasaron sin error específico
    if (!esPeru && erroresDetallados.length === 0) {
        erroresDetallados.push(`Moneda extranjera (${monedaVendedor}): requiere revisión visual del vendedor.`);
        faltantes.push(`pago en moneda ${monedaVendedor}`);
    }

    const motivoAlerta = erroresDetallados.join(' • ');

    // Regla Rojo #2 (solo para tiendas en moneda peruana S/): destino detectado no existe en ningún método del vendedor
    if (esPeru && destino && metodosLower.length > 0 && !destinoPermitido) {
        return {
            semaforo: 'ROJO',
            ocrEstado: 'bloqueado',
            codigoBloqueo: 'DESTINO_NO_ACEPTADO',
            mensajeUsuario: `Esta tienda solo recibe pagos a ${metodosPermitidos.join('/')}. Tu captura indica destino: ${destino}.`,
            textoLimpio,
            montoLeido,
            montoEsperado: montoEsperado !== null ? Number(montoEsperado) : null,
            montoCoincide,
            destino,
            destinoPermitido: false,
            destinoCoincideSeleccion: false,
            nroOperacion,
            ...valDest,
            fechaHoraTexto: fechaHoraParsed ? `${fechaHoraParsed.fechaStr} ${fechaHoraParsed.horaStr}` : '',
            fechaHoraValida: valFecha.fechaHoraValida,
            faltantes,
            erroresDetallados,
            motivoAlerta
        };
    }

    const esVerde = esPeru
        && montoCoincide
        && Boolean(destino)
        && destinoPermitido
        && destinoCoincideSeleccion
        && valDest.destinatarioCoincide
        && valFecha.fechaHoraValida
        && Boolean(nroOperacion);

    return {
        semaforo: esVerde ? 'VERDE' : 'AMARILLO',
        ocrEstado: esVerde ? 'verificado' : 'revision_manual',
        codigoBloqueo: null,
        mensajeUsuario: esVerde
            ? '✅ Comprobante verificado correctamente'
            : `⚠️ ${erroresDetallados[0] || 'No pudimos validar todos los datos en tu captura.'}`,
        textoLimpio,
        montoLeido,
        montoEsperado: montoEsperado !== null ? Number(montoEsperado) : null,
        montoCoincide,
        destino,
        destinoPermitido: esPeru ? destinoPermitido : true,
        destinoCoincideSeleccion,
        nroOperacion,
        ...valDest,
        fechaHoraTexto: fechaHoraParsed ? `${fechaHoraParsed.fechaStr} ${fechaHoraParsed.horaStr}` : '',
        fechaHoraValida: valFecha.fechaHoraValida,
        faltantes,
        erroresDetallados,
        motivoAlerta
    };
}

/**
 * Verifica de forma pura si un código de operación ya existe en un Array o Set local.
 */
export function verificarOperacionEnLista(codigoDetectado, operacionesUsadas) {
    const codigoNorm = String(codigoDetectado || '').trim().toUpperCase();
    if (!codigoNorm || !operacionesUsadas) return false;
    const iterable = operacionesUsadas instanceof Set
        ? operacionesUsadas
        : (Array.isArray(operacionesUsadas) ? operacionesUsadas : []);
    for (const item of iterable) {
        if (String(item || '').trim().toUpperCase() === codigoNorm) {
            return true;
        }
    }
    return false;
}

/**
 * Consulta en el backend del bot si el código de operación ya existe en otro pedido no rechazado.
 */
export async function verificarOperacionDuplicada(db, codigoDetectado, pedidoIdActual = null) {
    const nroOp = String(codigoDetectado || '').trim().toUpperCase();
    if (!nroOp) return { esDuplicado: false };
    try {
        const resp = await fetch('https://bot.panelagc.com/api/verificar-operacion-duplicada', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                nroOperacion: nroOp,
                pedidoIdActual: pedidoIdActual || null
            })
        });
        if (!resp.ok) return { esDuplicado: false };
        const data = await resp.json();
        return { esDuplicado: Boolean(data?.esDuplicado) };
    } catch (e) {
        console.warn('[OCR] Error consultando operación duplicada en backend:', e);
        return { esDuplicado: false };
    }
}

async function asegurarTesseract() {
    if (typeof window !== 'undefined' && window.Tesseract) return window.Tesseract;
    if (typeof document === 'undefined') throw new Error('Tesseract requiere un entorno de navegador.');
    await new Promise((resolve, reject) => {
        const existente = document.querySelector(`script[src*="tesseract.js"]`);
        if (existente) {
            existente.addEventListener('load', resolve, { once: true });
            existente.addEventListener('error', reject, { once: true });
            setTimeout(() => (window.Tesseract ? resolve() : reject(new Error('Timeout Tesseract'))), 10000);
            return;
        }
        const s = document.createElement('script');
        s.src = TESSERACT_CDN_URL;
        s.onload = resolve;
        s.onerror = () => reject(new Error('No se pudo cargar Tesseract.js'));
        document.head.appendChild(s);
    });
    return window.Tesseract;
}

/**
 * Prepara la imagen para OCR (escala mínima si es pequeña, inversión automática si es Dark Mode puro)
 * y genera una miniatura ligera DataURL en JPEG como respaldo.
 */
async function prepararImagenYPreview(archivoImagen) {
    if (typeof document === 'undefined' || !archivoImagen) {
        return { ocrInput: archivoImagen, previewDataUrl: '' };
    }
    return new Promise((resolve) => {
        const img = new Image();
        const isBlob = archivoImagen instanceof Blob;
        const srcUrl = isBlob ? URL.createObjectURL(archivoImagen) : String(archivoImagen);

        img.onload = () => {
            try {
                const w = img.naturalWidth || img.width || 800;
                const h = img.naturalHeight || img.height || 1200;

                const maxPrevW = 760;
                const scalePrev = w > maxPrevW ? maxPrevW / w : 1;
                const cPrev = document.createElement('canvas');
                cPrev.width = Math.round(w * scalePrev);
                cPrev.height = Math.round(h * scalePrev);
                const ctxPrev = cPrev.getContext('2d');
                ctxPrev.drawImage(img, 0, 0, cPrev.width, cPrev.height);
                const previewDataUrl = cPrev.toDataURL('image/jpeg', 0.65);

                const minOcrW = 1000;
                const scaleOcr = w < minOcrW ? minOcrW / w : 1;
                const cOcr = document.createElement('canvas');
                cOcr.width = Math.round(w * scaleOcr);
                cOcr.height = Math.round(h * scaleOcr);
                const ctxOcr = cOcr.getContext('2d');
                ctxOcr.drawImage(img, 0, 0, cOcr.width, cOcr.height);

                const imgData = ctxOcr.getImageData(0, 0, cOcr.width, cOcr.height);
                const px = imgData.data;
                let sumaLum = 0;
                const pasoMuestra = 16;
                let muestras = 0;
                for (let i = 0; i < px.length; i += 4 * pasoMuestra) {
                    sumaLum += (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
                    muestras++;
                }
                const lumPromedio = muestras > 0 ? sumaLum / muestras : 150;

                if (lumPromedio < 65) {
                    for (let i = 0; i < px.length; i += 4) {
                        px[i] = 255 - px[i];
                        px[i + 1] = 255 - px[i + 1];
                        px[i + 2] = 255 - px[i + 2];
                    }
                    ctxOcr.putImageData(imgData, 0, 0);
                }

                if (isBlob) URL.revokeObjectURL(srcUrl);
                resolve({ ocrInput: cOcr, previewDataUrl });
            } catch (e) {
                if (isBlob) URL.revokeObjectURL(srcUrl);
                resolve({ ocrInput: archivoImagen, previewDataUrl: '' });
            }
        };

        img.onerror = () => {
            if (isBlob) URL.revokeObjectURL(srcUrl);
            resolve({ ocrInput: archivoImagen, previewDataUrl: '' });
        };

        img.src = srcUrl;
    });
}

/**
 * Calcula las coordenadas verticales [sy, sy + sh] de la franja del monto usando
 * las líneas y bounding boxes de resOcr.data.lines cuando existen, aislando el monto
 * para evitar "¡Yapeaste!", banners temáticos (ej. José Quiñones) y el nombre del titular.
 */
function calcularBandaMontoDesdeLineas(w, h, ocrLines) {
    const defaultBand = {
        sx: Math.round(w * 0.05),
        sy: Math.round(h * 0.24),
        sw: Math.max(1, Math.round(w * 0.90)),
        sh: Math.max(1, Math.round(h * 0.22))
    };

    if (!Array.isArray(ocrLines) || ocrLines.length === 0) return defaultBand;

    const validLines = ocrLines
        .map(ln => ({
            raw: String(ln?.text || '').trim(),
            norm: normalizarTextoSinTildes(ln?.text || ''),
            bbox: ln?.bbox || null
        }))
        .filter(ln =>
            ln.raw
            && ln.bbox
            && Number.isFinite(ln.bbox.y0)
            && Number.isFinite(ln.bbox.y1)
            && ln.bbox.y1 > ln.bbox.y0
            && ln.bbox.y0 >= 0
            && ln.bbox.y1 <= h
        )
        .sort((a, b) => a.bbox.y0 - b.bbox.y0);

    if (validLines.length === 0) return defaultBand;

    const regexHeaderTop = /(?:yapeaste|yapeo\s+exitoso|plineaste|plineo(?:\s+exitoso)?|enviaste|pago\s+exitoso|transferencia\s+exitosa|constancia\s+de\s+pago|jose\s+quinones|quinones)/i;
    const regexBottomMeta = /(?:(?:\d{1,2}\s*(?:de\s+)?(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic))|(?:\d{1,2}[\/\-]){2}20\d{2}|\d{1,2}\s*:\s*\d{2}\s*(?:a|p)\.?\s*m|c[o0]d(?:igo|\.?)\s+de\s+seguridad|\bdestino\b|\benviado\s+a\b|\borigen\b|operaci[o06e]n|\bcelular\b|\bmensaje\b)/i;
    const regexTitular = /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ*.]{0,22}(?:\s+[A-ZÁÉÍÓÚÑa-záéíóúñ*.]{1,22}){1,5}$/;
    const regexPalabrasNoTitular = /\b(yape|yapeaste|plin|plineaste|plineo|destino|origen|operacion|celular|comision|enviaste|enviado|exitoso|pago|quinones|codigo|seguridad|datos|transaccion|interbank)\b/i;

    let topY = null;
    for (const ln of validLines) {
        if (ln.bbox.y1 <= h * 0.58 && regexHeaderTop.test(ln.norm)) {
            topY = Math.max(topY ?? 0, ln.bbox.y1 + Math.max(3, Math.round(h * 0.004)));
        }
    }

    const minBottomSearchY = topY !== null
        ? (topY + Math.round(h * 0.032))
        : Math.round(h * 0.22);

    let bottomY = null;
    for (const ln of validLines) {
        if (ln.bbox.y0 <= minBottomSearchY) continue;
        const esMeta = regexBottomMeta.test(ln.norm);
        const esTitular = !/\d/.test(ln.raw)
            && regexTitular.test(ln.raw)
            && !regexPalabrasNoTitular.test(ln.norm);
        if (esMeta || esTitular) {
            bottomY = ln.bbox.y0 - Math.max(3, Math.round(h * 0.004));
            break;
        }
    }

    let sy = defaultBand.sy;
    let sh = defaultBand.sh;

    if (topY !== null && bottomY !== null && (bottomY - topY) >= h * 0.042 && (bottomY - topY) <= h * 0.36) {
        sy = topY;
        sh = bottomY - topY;
    } else if (topY !== null && topY < h * 0.62) {
        sy = topY;
        sh = Math.min(Math.round(h * 0.19), h - sy);
    } else if (bottomY !== null && bottomY > h * 0.20) {
        sy = Math.max(Math.round(h * 0.14), bottomY - Math.round(h * 0.18));
        sh = Math.max(Math.round(h * 0.06), bottomY - sy);
    }

    // Si alguna línea dentro de la franja ya contiene S/ o dígitos del monto, asegurar que su bbox completo quede incluido
    for (const ln of validLines) {
        if (ln.bbox.y0 >= sy - Math.round(h * 0.015) && ln.bbox.y1 <= sy + sh + Math.round(h * 0.015)) {
            if (/(?:(?:s|5|\$)\s*\/|\bpen\b|\d)/i.test(ln.norm) && !regexHeaderTop.test(ln.norm) && !regexBottomMeta.test(ln.norm)) {
                const padV = Math.max(4, Math.round(h * 0.006));
                const newTop = Math.max(0, Math.min(sy, ln.bbox.y0 - padV));
                const newBot = Math.min(h, Math.max(sy + sh, ln.bbox.y1 + padV));
                sy = newTop;
                sh = newBot - newTop;
            }
        }
    }

    sy = Math.max(0, Math.min(h - 20, Math.round(sy)));
    sh = Math.max(20, Math.min(h - sy, Math.round(sh)));

    return {
        sx: Math.round(w * 0.05),
        sy,
        sw: Math.max(1, Math.round(w * 0.90)),
        sh
    };
}

/**
 * Recorta la franja del monto aislando los dígitos mediante bounding boxes (resOcr.data.lines)
 * o proporción segura, añade margen blanco (con escalado 2x si la franja es baja) y permite
 * modo binarizado o escala de grises contrastada para el reintento sin whitelist agresivo.
 */
export function recortarZonaMonto(ocrCanvas, ocrLines = null, opts = {}) {
    if (typeof document === 'undefined' || !ocrCanvas || typeof ocrCanvas.getContext !== 'function') {
        return ocrCanvas;
    }

    const w = ocrCanvas.width || 0;
    const h = ocrCanvas.height || 0;
    if (!w || !h) return ocrCanvas;

    const binarizar = opts?.binarizar !== false;
    const { sx, sy, sw, sh } = calcularBandaMontoDesdeLineas(w, h, ocrLines);

    const scale = sh < 180 ? 2 : 1;
    const pad = 18;
    const dstW = sw * scale;
    const dstH = sh * scale;

    const cRoi = document.createElement('canvas');
    cRoi.width = dstW + pad * 2;
    cRoi.height = dstH + pad * 2;
    const ctxRoi = cRoi.getContext('2d');
    ctxRoi.fillStyle = '#FFFFFF';
    ctxRoi.fillRect(0, 0, cRoi.width, cRoi.height);
    ctxRoi.imageSmoothingEnabled = true;
    ctxRoi.drawImage(ocrCanvas, sx, sy, sw, sh, pad, pad, dstW, dstH);

    const imgData = ctxRoi.getImageData(0, 0, cRoi.width, cRoi.height);
    const px = imgData.data;
    for (let i = 0; i < px.length; i += 4) {
        const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
        let v;
        if (binarizar) {
            v = lum < 142 ? 0 : 255;
        } else {
            // Escala de grises suave con contraste reforzado para no amputar trazos de montos enteros como "S/ 12"
            v = lum > 225 ? 255 : Math.max(0, Math.min(255, Math.round((lum - 45) * 1.32)));
        }
        px[i] = v;
        px[i + 1] = v;
        px[i + 2] = v;
    }
    ctxRoi.putImageData(imgData, 0, 0);

    return cRoi;
}

export function seleccionarMontoDesdeTextoRoi(textoZonaMontoRaw, montoEsperadoRoi = null, monedaVendedorRoi = 'S/') {
    // Unir dígitos con decimales separados por saltos de línea en PSM 11 (ej. "12\n.\n14" o "12.\n14" -> "12.14")
    const textoZonaMonto = String(textoZonaMontoRaw || '')
        .replace(/(\d+)[ \t]*\r?\n[ \t]*([.,])[ \t]*\r?\n[ \t]*(\d{1,2})\b/g, '$1$2$3')
        .replace(/(\d+[.,])[ \t]*\r?\n[ \t]*(\d{1,2})\b/g, '$1$2')
        .replace(/(\d+)[ \t]*\r?\n[ \t]*([.,]\d{1,2})\b/g, '$1$2');

    const resMontoRoi = extraerMonto(textoZonaMonto, montoEsperadoRoi, monedaVendedorRoi);
    if (resMontoRoi.montoLeido !== null && Number.isFinite(resMontoRoi.montoLeido) && resMontoRoi.montoCoincide) {
        return resMontoRoi.montoLeido;
    }

    const esperadoNum = (montoEsperadoRoi !== null && montoEsperadoRoi !== undefined && montoEsperadoRoi !== '')
        ? Number(montoEsperadoRoi)
        : null;

    // Fallback: buscar números en línea propia prioritizando coincidencia exacta con esperadoNum
    const lineasRoi = normalizarOcrCerosMonto(textoZonaMonto)
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(Boolean);
    const candidatosLinea = [];

    for (let idx = 0; idx < lineasRoi.length; idx++) {
        const linea = lineasRoi[idx];
        if (/^\d[ \t]+\d[ \t]+\d$/.test(linea) || /seguridad/i.test(linea)) continue;
        const mLinea = linea.match(/^(?:(?:[Ss$]\s*[\/|!lI.]?|5\s*[\/|!])\s*|[.\-\s]{0,2})?(\d+(?:\s*[.,]\s*\d{3})*(?:\s*[.,]\s*\d{1,2})?|\d+(?:\s*[.,]\s*\d{1,2})?)\s*[.,]?$/);
        if (!mLinea) continue;
        const rawNum = mLinea[1];
        const val = parseMontoPeruano(rawNum);
        if (Number.isFinite(val) && val > 0 && val < 1000000) {
            const tieneDecimales = /[.,]\s*\d{1,2}$/.test(rawNum);
            const cantDigitos = rawNum.replace(/\D/g, '').length;
            candidatosLinea.push({ val, rawNum, tieneDecimales, cantDigitos });

            // Si el OCR dividió enteros y centavos en 2 líneas consecutivas (ej. "12" y "14")
            const sigLinea = lineasRoi[idx + 1] || '';
            if (!tieneDecimales && /^\d{1,4}$/.test(rawNum.trim()) && /^\d{2}$/.test(sigLinea)) {
                const combinado = parseFloat(`${rawNum.trim()}.${sigLinea}`);
                if (Number.isFinite(combinado) && combinado > 0 && combinado < 100000) {
                    candidatosLinea.push({
                        val: combinado,
                        rawNum: `${rawNum.trim()}.${sigLinea}`,
                        tieneDecimales: true,
                        cantDigitos: (rawNum.trim() + sigLinea).length
                    });
                }
            }
        }
    }

    if (candidatosLinea.length > 0) {
        if (esperadoNum !== null && Number.isFinite(esperadoNum)) {
            for (const c of [...candidatosLinea]) {
                const resc = intentarRescatarDecimalSinPunto(c.rawNum, c.val, esperadoNum);
                if (resc !== null) {
                    candidatosLinea.push({ val: resc, rawNum: String(resc), tieneDecimales: true, cantDigitos: String(resc).replace(/\D/g, '').length });
                }
            }
            const exacto = candidatosLinea.find(c => Math.abs(c.val - esperadoNum) < 0.01);
            if (exacto) {
                return exacto.val;
            }
        }

        if (resMontoRoi.montoLeido !== null && Number.isFinite(resMontoRoi.montoLeido)) {
            return resMontoRoi.montoLeido;
        }

        const conDecimales = candidatosLinea.filter(c => c.tieneDecimales);
        const sinRuido1Digito = candidatosLinea.filter(c => c.cantDigitos >= 2 || c.tieneDecimales);
        const pool = conDecimales.length > 0 ? conDecimales : (sinRuido1Digito.length > 0 ? sinRuido1Digito : candidatosLinea);
        return pool[0].val;
    }

    return (resMontoRoi.montoLeido !== null && Number.isFinite(resMontoRoi.montoLeido))
        ? resMontoRoi.montoLeido
        : null;
}

function buildOcrDataPayload(evaluacion, ahoraMs) {
    return {
        ocrEstado: evaluacion.ocrEstado,
        semaforo: evaluacion.semaforo,
        nroOperacion: evaluacion.nroOperacion || '',
        montoLeido: evaluacion.montoLeido,
        montoEsperado: evaluacion.montoEsperado,
        destino: evaluacion.destino || '',
        destinoCoincideSeleccion: evaluacion.destinoCoincideSeleccion ?? true,
        celularCoincide: evaluacion.celularCoincide,
        nombreCoincide: evaluacion.nombreCoincide,
        fechaHoraTexto: evaluacion.fechaHoraTexto || '',
        fechaHoraValida: evaluacion.fechaHoraValida,
        motivoAlerta: evaluacion.motivoAlerta || '',
        erroresDetallados: evaluacion.erroresDetallados || [],
        faltantes: evaluacion.faltantes || [],
        analizadoEn: ahoraMs
    };
}

/**
 * Función modular principal:
 * Analiza un comprobante de pago usando Tesseract.js ('spa'), valida reglas de Panel A.G.C.,
 * consulta duplicados en Firestore ('pedidos') y retorna el estado semáforo (VERDE / AMARILLO / ROJO).
 */
export async function analizarComprobantePago(archivoImagen, datosPedido = {}, datosVendedor = {}, options = {}) {
    const onProgress = options?.onProgress || datosPedido?.onProgress;
    const pedidoIdActual = options?.pedidoIdActual || datosPedido?.id || null;
    const ahoraMs = options?.ahoraMs || Date.now();
    let db = options?.db || null;
    if (!db) {
        try {
            if (getApps().length) db = getFirestore(getApp());
        } catch (e) { }
    }

    const Tesseract = await asegurarTesseract();
    const { ocrInput, previewDataUrl } = await prepararImagenYPreview(archivoImagen);

    if (onProgress) onProgress(5);
    let textoCrudo = '';
    let evaluacion;
    const worker = await Tesseract.createWorker('spa', 1, {
        logger: m => {
            if (onProgress && m.status === 'recognizing text') {
                onProgress(Math.max(10, Math.min(95, Math.round((m.progress || 0) * 100))));
            }
        }
    });

    try {
        const resOcr = await worker.recognize(ocrInput);
        textoCrudo = resOcr?.data?.text || '';
        if (onProgress) onProgress(92);

        evaluacion = extraerYValidarTextoOCR(textoCrudo, datosPedido, datosVendedor, ahoraMs, options);

        const montoEsperadoPass2 = datosPedido?.montoEsperado ?? datosPedido?.montoATransferir ?? datosPedido?.precioTotal ?? datosPedido?.precio ?? null;
        const monedaVendedorPass2 = datosVendedor?.currency || datosPedido?.moneda || 'S/';
        const primerPaseSinCoincidencia = evaluacion.montoLeido === null
            || (montoEsperadoPass2 !== null && montoEsperadoPass2 !== undefined && montoEsperadoPass2 !== '' && !evaluacion.montoCoincide);

        // Segundo pase OCR en ROI de monto (aislado por bounding boxes de resOcr.data.lines) si el primer escaneo falló
        if (primerPaseSinCoincidencia) {
            const ocrLinesPass1 = resOcr?.data?.lines || null;
            const esperadoNumPass2 = (montoEsperadoPass2 !== null && montoEsperadoPass2 !== undefined && montoEsperadoPass2 !== '')
                ? Number(montoEsperadoPass2)
                : null;

            // Pase 2A: ROI binarizado con PSM 11
            const canvasZonaMontoBin = recortarZonaMonto(ocrInput, ocrLinesPass1, { binarizar: true });
            await worker.setParameters({
                tessedit_pageseg_mode: '11',
                tessedit_char_whitelist: '0123456789.,S/ '
            });
            const resRoiA = await worker.recognize(canvasZonaMontoBin);
            const textoZonaMontoRawA = resRoiA?.data?.text || '';
            console.log('[OCR] Texto zona monto (2A):', textoZonaMontoRawA);

            let montoRescatado = seleccionarMontoDesdeTextoRoi(textoZonaMontoRawA, montoEsperadoPass2, monedaVendedorPass2);
            let rescatadoCoincide = montoRescatado !== null
                && esperadoNumPass2 !== null
                && Number.isFinite(esperadoNumPass2)
                && Math.abs(montoRescatado - esperadoNumPass2) < 0.01;

            // Pase 2B: Reintento sin tessedit_char_whitelist agresivo (ideal para montos enteros como "S/ 12" o "S 12")
            if (montoRescatado === null || (esperadoNumPass2 !== null && Number.isFinite(esperadoNumPass2) && !rescatadoCoincide)) {
                const canvasZonaMontoSuave = recortarZonaMonto(ocrInput, ocrLinesPass1, { binarizar: false });
                await worker.setParameters({
                    tessedit_pageseg_mode: '6',
                    tessedit_char_whitelist: ''
                });
                const resRoiB = await worker.recognize(canvasZonaMontoSuave);
                const textoZonaMontoRawB = resRoiB?.data?.text || '';
                console.log('[OCR] Texto zona monto sin whitelist (2B):', textoZonaMontoRawB);

                const montoRescatadoB = seleccionarMontoDesdeTextoRoi(textoZonaMontoRawB, montoEsperadoPass2, monedaVendedorPass2);
                const coincideB = montoRescatadoB !== null
                    && esperadoNumPass2 !== null
                    && Number.isFinite(esperadoNumPass2)
                    && Math.abs(montoRescatadoB - esperadoNumPass2) < 0.01;

                if (coincideB || (montoRescatado === null && montoRescatadoB !== null)) {
                    montoRescatado = montoRescatadoB;
                    rescatadoCoincide = coincideB;
                }
            }

            if (montoRescatado !== null && (evaluacion.montoLeido === null || rescatadoCoincide)) {
                textoCrudo = `S/ ${montoRescatado}\n${textoCrudo}`;
                evaluacion = extraerYValidarTextoOCR(textoCrudo, datosPedido, datosVendedor, ahoraMs, options);
            }
        }
    } finally {
        await worker.terminate();
    }

    if (onProgress) onProgress(98);

    // Regla Rojo #1A: Verificar anti-duplicado local si se envía lista de operaciones usadas
    if (evaluacion.nroOperacion && evaluacion.semaforo !== 'ROJO' && verificarOperacionEnLista(evaluacion.nroOperacion, options?.operacionesUsadas)) {
        if (onProgress) onProgress(100);
        const erroresDup = ['Comprobante duplicado: este N° de operación ya fue utilizado en otro pago.', ...(evaluacion.erroresDetallados || [])];
        const resBloqueo = {
            ...evaluacion,
            semaforo: 'ROJO',
            ocrEstado: 'bloqueado',
            codigoBloqueo: 'OPERACION_DUPLICADA',
            esDuplicado: true,
            erroresDetallados: erroresDup,
            motivoAlerta: erroresDup.join(' • '),
            mensajeUsuario: 'Este comprobante ya fue utilizado en otro pedido.',
            previewDataUrl
        };
        return { ...resBloqueo, ocrData: buildOcrDataPayload(resBloqueo, ahoraMs) };
    }

    // Regla Rojo #1B: Verificar anti-duplicado vía backend (/api/verificar-operacion-duplicada)
    if (evaluacion.nroOperacion && evaluacion.semaforo !== 'ROJO' && !options?.soloValidacionLocal) {
        const dup = await verificarOperacionDuplicada(db, evaluacion.nroOperacion, pedidoIdActual);
        if (dup.esDuplicado) {
            if (onProgress) onProgress(100);
            const erroresDup = ['Comprobante duplicado: este N° de operación ya fue utilizado en otro pedido.', ...(evaluacion.erroresDetallados || [])];
            const resBloqueo = {
                ...evaluacion,
                semaforo: 'ROJO',
                ocrEstado: 'bloqueado',
                codigoBloqueo: 'OPERACION_DUPLICADA',
                esDuplicado: true,
                erroresDetallados: erroresDup,
                motivoAlerta: erroresDup.join(' • '),
                mensajeUsuario: 'Este comprobante ya fue utilizado en otro pedido.',
                previewDataUrl
            };
            return { ...resBloqueo, ocrData: buildOcrDataPayload(resBloqueo, ahoraMs) };
        }
    }

    if (onProgress) onProgress(100);

    return {
        ...evaluacion,
        esDuplicado: false,
        previewDataUrl,
        ocrData: buildOcrDataPayload(evaluacion, ahoraMs)
    };
}
