/* PROTÓTIPO — ferramenta de agressão de grandes players.
   Não faz parte da oficial v29: só carrega em prototipo-agressao.html.

   Regra honesta com OHLCV (Yahoo, delay ~15min): NÃO temos tick a
   tick, book nem identificação de player. A marca é uma INFERÊNCIA
   de agressão institucional a partir de, no mesmo candle já fechado:
   - volume relativo alto vs mediana dos 20 candles anteriores;
   - corpo/deslocamento grande em ATR, fechando perto do extremo;
   - rompimento do extremo dos 20 candles anteriores (bônus);
   - absorção: volume alto, pouco deslocamento e pavio de rejeição
     (quem absorve é o lado contrário ao pavio).
   Sem look-ahead: cada evento usa só candles até o fechamento dele.
   É leitura de fluxo inferido — não é agressão real medida, não
   identifica grande player e não é garantia nem recomendação. */
'use strict';

const AggressionCore = (() => {
  function median(xs) {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  /* ATR até o candle i (inclusive): conhecido no fechamento de i */
  function atrAt(bars, i, period) {
    const p = period || 14;
    if (i < 1) return 0;
    const from = Math.max(1, i - p + 1);
    let sum = 0, cnt = 0;
    for (let j = from; j <= i; j++) {
      const b = bars[j], prev = bars[j - 1];
      sum += Math.max(b.h - b.l,
        Math.abs(b.h - prev.c), Math.abs(b.l - prev.c));
      cnt++;
    }
    return cnt ? sum / cnt : 0;
  }

  /* todos os candidatos, sem teto: detecção pura, sem look-ahead */
  function detect(bars, opts) {
    opts = opts || {};
    if (!bars || bars.length < 45) return [];
    const n = bars.length;
    const window = Math.min(n, opts.window || 240);
    const start = Math.max(21, n - window);
    const out = [];
    for (let i = start; i < n; i++) {
      const b = bars[i];
      const prev = bars.slice(i - 20, i);
      const medVol = median(prev.map(x => x.v || 0));
      if (!medVol || !b.v) continue;      /* sem volume, sem marca */
      const relVol = b.v / medVol;
      if (relVol < 1.8) continue;
      const atr = atrAt(bars, i, 14);
      if (!atr) continue;
      const range = b.h - b.l;
      if (range <= 0) continue;
      const body = Math.abs(b.c - b.o);
      const bodyRatio = body / range;
      const closeLoc = (b.c - b.l) / range;   /* 1 = fechou na máxima */
      const upperWick = (b.h - Math.max(b.o, b.c)) / range;
      const lowerWick = (Math.min(b.o, b.c) - b.l) / range;
      const prevHigh = Math.max(...prev.map(x => x.h));
      const prevLow = Math.min(...prev.map(x => x.l));
      const volScore = Math.min(3, (relVol - 1.8) / 1.1);

      /* --- absorção: volume alto, pouco deslocamento, rejeição --- */
      if (relVol >= 2 && range >= 0.8 * atr && bodyRatio <= 0.3) {
        if (lowerWick >= 0.45 && closeLoc >= 0.55) {
          /* pavio inferior rejeitado: compradores absorveram a venda */
          out.push({ side: 'compra', kind: 'absorcao', idx: i,
            price: b.c, zoneLo: b.l, zoneHi: Math.max(b.o, b.c),
            relVol, atr, breakout: false,
            score: 3 + volScore + lowerWick * 2 });
          continue;
        }
        if (upperWick >= 0.45 && closeLoc <= 0.45) {
          out.push({ side: 'venda', kind: 'absorcao', idx: i,
            price: b.c, zoneLo: Math.min(b.o, b.c), zoneHi: b.h,
            relVol, atr, breakout: false,
            score: 3 + volScore + upperWick * 2 });
          continue;
        }
      }

      /* --- agressão: deslocamento + fechamento no extremo --- */
      const disp = body / atr;
      if (disp < 0.55 || bodyRatio < 0.5) continue;
      if (b.c > b.o && closeLoc >= 0.72) {
        const breakout = b.c > prevHigh;
        const score = 2 + volScore + Math.min(2, disp)
          + (closeLoc - 0.72) * 4 + (breakout ? 1.2 : 0);
        if (score >= 4.2)
          out.push({ side: 'compra', kind: 'agressao', idx: i,
            price: b.c, zoneLo: Math.min(b.o, b.c), zoneHi: b.h,
            relVol, atr, breakout, score });
      } else if (b.c < b.o && closeLoc <= 0.28) {
        const breakout = b.c < prevLow;
        const score = 2 + volScore + Math.min(2, disp)
          + (0.28 - closeLoc) * 4 + (breakout ? 1.2 : 0);
        if (score >= 4.2)
          out.push({ side: 'venda', kind: 'agressao', idx: i,
            price: b.c, zoneLo: b.l, zoneHi: Math.max(b.o, b.c),
            relVol, atr, breakout, score });
      }
    }
    return out;
  }

  /* density: 'enxuta' | 'normal' | 'completa' (teto por lado) */
  function compute(bars, opts) {
    opts = opts || {};
    const cap = { enxuta: 2, normal: 3, completa: 4 }[opts.density] || 2;
    if (!bars || bars.length < 45)
      return { events: [], cap, atr: 0 };
    const n = bars.length;
    const window = Math.min(n, opts.window ||
      (opts.tf === '1d' ? 180 : opts.tf === '1wk' ? 156 : 240));
    const atr = atrAt(bars, n - 1, 14) || bars[n - 1].c * 0.01;
    const cands = detect(bars, { ...opts, window }).map(e => ({
      ...e,
      /* recência pesa forte: marca velha fora da vista não ajuda;
         o teto no score evita um pico antigo dominar para sempre */
      rank: Math.min(e.score, 7) +
        ((e.idx - (n - window)) / Math.max(1, window)) * 5,
      strength: e.score >= 6.2 ? 3 : e.score >= 5 ? 2 : 1
    }));
    const events = [];
    ['compra', 'venda'].forEach(side => {
      const kept = [];
      cands.filter(e => e.side === side)
        .sort((a, b) => b.rank - a.rank)
        .forEach(e => {
          if (kept.length >= cap) return;
          /* sem empilhar marcas coladas do mesmo lado */
          if (kept.some(k => Math.abs(k.idx - e.idx) < 5 ||
              (Math.abs(k.price - e.price) < 0.8 * atr &&
               Math.abs(k.idx - e.idx) < 30))) return;
          kept.push(e);
        });
      events.push(...kept);
    });
    events.sort((a, b) => a.idx - b.idx);
    return { events, cap, atr };
  }

  return { compute, detect, atrAt };
})();
if (typeof globalThis !== 'undefined')
  globalThis.AggressionCore = AggressionCore;

/* ---------- tabela BDI “Tick by tick” (importação local) -----
   Caminho real verificado em 23/12/2026: menu superior do BDI
   Equities > Summary of equities > campo Table = Tick by tick
   (table=TickByTickVariableIncome) > digitar o ticker; o CSV sai
   pelo link da data em “History of the last 20 business days”
   (arquivos.b3.com.br/bdi/tabelas/tickercsv/<dd-mm-yyyy>).
   URL direta da tabela (trocar a data dd-mm-yyyy; sem o parâmetro
   classification o site cai na tela Download; confira o campo
   Initial Date, pois o site pode avançar a data):
   arquivos.b3.com.br/bdi/tabelas/<dd-mm-yyyy>?classification=
   7b1adb82-a8be-4d9d-8fcf-335da462fc25&table=
   TickByTickVariableIncome&lang=en-US
   Colunas: Symbol, Trade Quantity, Price, Trade Identification,
   Trade Date, Entry Time, Entry Buyer, Entry Seller. O CSV pode
   trazer preâmbulo antes do cabeçalho ';'. Compatível também com
   o cabeçalho em português e com o layout antigo NEGOCIOSAVISTA
   (.txt/.zip), se o usuário tiver.
   O arquivo NÃO traz o lado do agressor. O lado é ESTIMADO pela
   tick rule (preço subiu vs negócio anterior = agressão de compra;
   caiu = venda; igual mantém o último lado). Negócios, preços,
   quantidades e saldo por corretora são reais do arquivo.
   Tudo é processado localmente: nada é enviado nem publicado. */
const B3Core = (() => {
  const ALIASES = {
    date: ['datareferencia', 'reportdate', 'rptdt', 'datanegocio',
      'tradedate', 'datadopregao', 'data'],
    ticker: ['codigoinstrumento', 'codigodoinstrumento',
      'tickersymbol', 'tckrsymb', 'codigoif', 'papel', 'ativo',
      'instrumento', 'symbol'],
    action: ['acaoatualizacao', 'updateaction'],
    price: ['preconegocio', 'precodonegocio', 'grosstradeamount',
      'preco', 'price'],
    qty: ['quantidadenegociada', 'tradequantity', 'quantidade',
      'qty'],
    time: ['horafechamento', 'horadonegocio', 'horarionegocio',
      'entrytime', 'hora', 'horario'],
    session: ['tiposessaopregao', 'tradingsessionidentification'],
    buyer: ['codigoparticipantecomprador',
      'participantecomprador', 'buyerparticipantcode', 'entrybuyer'],
    seller: ['codigoparticipantevendedor',
      'participantevendedor', 'sellerparticipantcode', 'entryseller']
  };
  const norm = s => String(s || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
  function parseNumber(s, isPrice) {
    if (s == null) return NaN;
    let t = String(s).trim().replace(/\s/g, '');
    if (!t) return NaN;
    if (t.includes(',') && t.includes('.')) {
      /* decimal é o último separador: 1.234,56 (pt) ou 1,234.56 (en) */
      if (t.lastIndexOf(',') > t.lastIndexOf('.'))
        t = t.replace(/\./g, '').replace(',', '.');
      else t = t.replace(/,/g, '');
    } else if (isPrice) {
      /* preço B3 vem com 3 casas: 31,570 = 31.57 (não é milhar);
         em inglês, 40.10 já é decimal com ponto */
      if (t.includes(',')) t = t.replace(',', '.');
    } else if (/^\d{1,3}([.,]\d{3})+$/.test(t))
      t = t.replace(/[.,]/g, ''); /* quantidade: 2.000 ou 2,000 */
    else if (t.includes(',')) t = t.replace(',', '.');
    return Number(t);
  }
  function detectSep(headerLine) {
    const counts = [';', '\t', '|', ','].map(sep =>
      [sep, headerLine.split(sep).length - 1]);
    counts.sort((a, b) => b[1] - a[1]);
    return counts[0][1] > 0 ? counts[0][0] : ';';
  }
  function headerMap(headerLine, sep) {
    const cols = headerLine.split(sep).map(norm);
    const map = {};
    for (const [field, names] of Object.entries(ALIASES)) {
      const i = cols.findIndex(c => names.includes(c));
      if (i >= 0) map[field] = i;
    }
    return map;
  }
  function parseTime(s) {
    const t = String(s || '').trim();
    let m = t.match(/^(\d{2}):(\d{2})(?::(\d{2}))?/);
    if (m) return (+m[1]) * 3600 + (+m[2]) * 60 + (+(m[3] || 0));
    const d = t.replace(/\D/g, '');
    if (d.length >= 6)
      return (+d.slice(0, 2)) * 3600 + (+d.slice(2, 4)) * 60 +
        (+d.slice(4, 6));
    if (d.length === 4) return (+d.slice(0, 2)) * 3600 +
      (+d.slice(2, 4)) * 60;
    return null;
  }
  const fmtDate = s => {
    const m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})/) ||
      String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (!m) return null;
    return m[1].length === 4
      ? { iso: m[0], br: m[3] + '/' + m[2] }
      : { iso: m[3] + '-' + m[2] + '-' + m[1],
          br: m[1] + '/' + m[2] };
  };

  function createAggregator(ticker) {
    const want = String(ticker || '').toUpperCase();
    const agg = {
      ticker: want, date: null, trades: 0, skipped: 0,
      buyQty: 0, sellQty: 0, unknownQty: 0, finVol: 0,
      auctionTrades: 0, auctionQty: 0,
      directTrades: 0, directQty: 0,
      saldoFin: 0, firstPrice: null, lastPrice: null,
      high: null, low: null,
      levels: new Map(), buckets: new Map(), brokers: new Map(),
      _prevPrice: null, _lastSide: null, _map: null, _sep: ';',
      _headerSeen: false, _preamble: 0
    };
    agg.feedLine = line => {
      if (!line || !line.trim()) return;
      if (!agg._headerSeen) {
        /* CSV do BDI: preâmbulo (título, descrição, glossário)
           antes do cabeçalho — procura a linha de colunas */
        const sep = detectSep(line);
        const map = headerMap(line, sep);
        if (map.ticker != null && map.price != null &&
            map.qty != null) {
          agg._sep = sep; agg._map = map; agg._headerSeen = true;
        } else if (++agg._preamble > 60) throw new Error('layout');
        return;
      }
      const f = line.split(agg._sep);
      const m = agg._map;
      const tick = String(f[m.ticker] || '').trim().toUpperCase();
      if (tick !== want) { agg.skipped++; return; }
      if (m.action != null && String(f[m.action]).trim() === '2')
        return; /* negócio excluído */
      const price = parseNumber(f[m.price], true);
      const qty = parseNumber(f[m.qty]);
      if (!(price > 0) || !(qty > 0)) return;
      if (!agg.date && m.date != null) agg.date = fmtDate(f[m.date]);
      const secs = m.time != null ? parseTime(f[m.time]) : null;
      /* leilão de fechamento (print único ~18h05, preço único):
         tick rule não vale ali — conta no volume/corretora, mas
         fica fora do saldo estimado, das zonas e dos buckets */
      const buyerCode = m.buyer != null ?
        String(f[m.buyer] || '').trim() : '';
      const sellerCode = m.seller != null ?
        String(f[m.seller] || '').trim() : '';
      /* negócio direto (mesma corretora dos dois lados): não há
         agressor — fora do saldo estimado e das zonas */
      const direct = !!buyerCode && buyerCode === sellerCode;
      if (direct) { agg.directTrades++; agg.directQty += qty; }
      const auction = direct ||
        (secs != null && secs >= 18 * 3600);
      if (!direct && secs != null && secs >= 18 * 3600) {
        agg.auctionTrades++; agg.auctionQty += qty;
      }
      /* tick rule: lado estimado do agressor */
      let side = null;
      if (agg._prevPrice != null) {
        if (price > agg._prevPrice) side = 'compra';
        else if (price < agg._prevPrice) side = 'venda';
        else side = agg._lastSide;
      }
      if (side) agg._lastSide = side;
      agg._prevPrice = price;
      const fin = price * qty;
      agg.trades++; agg.finVol += fin;
      if (agg.firstPrice == null) agg.firstPrice = price;
      agg.lastPrice = price;
      agg.high = agg.high == null ? price : Math.max(agg.high, price);
      agg.low = agg.low == null ? price : Math.min(agg.low, price);
      if (auction) { /* sem lado estimado no leilão */ }
      else if (side === 'compra') {
        agg.buyQty += qty; agg.saldoFin += fin;
      } else if (side === 'venda') {
        agg.sellQty += qty; agg.saldoFin -= fin;
      } else agg.unknownQty += qty;
      const signed = auction ? 0 : side === 'compra' ? fin :
        side === 'venda' ? -fin : 0;
      if (auction) {
        const bA = m.buyer != null ? String(f[m.buyer] || '').trim() : '';
        const sA = m.seller != null ? String(f[m.seller] || '').trim() : '';
        if (bA) agg.brokers.set(bA, (agg.brokers.get(bA) || 0) + qty);
        if (sA) agg.brokers.set(sA, (agg.brokers.get(sA) || 0) - qty);
        return;
      }
      const lvlKey = Math.round(price * 100);
      let lv = agg.levels.get(lvlKey);
      if (!lv) {
        lv = { price, buyFin: 0, sellFin: 0, saldoFin: 0, finVol: 0,
          qty: 0, trades: 0, buckets: new Set(), buyBuckets: new Set(),
          sellBuckets: new Set() };
        agg.levels.set(lvlKey, lv);
      }
      lv.finVol += fin; lv.qty += qty; lv.trades++;
      lv.saldoFin += signed;
      if (side === 'compra') lv.buyFin += fin;
      if (side === 'venda') lv.sellFin += fin;
      const bucketMin = secs == null ? -1 : Math.floor(secs / 900);
      if (bucketMin >= 0) {
        lv.buckets.add(bucketMin);
        if (side === 'compra') lv.buyBuckets.add(bucketMin);
        if (side === 'venda') lv.sellBuckets.add(bucketMin);
        let bk = agg.buckets.get(bucketMin);
        if (!bk) {
          bk = { startMin: bucketMin * 15, buyFin: 0, sellFin: 0,
            saldoFin: 0, finVol: 0, trades: 0, first: price,
            last: price, high: price, low: price, vwapFin: 0,
            qty: 0 };
          agg.buckets.set(bucketMin, bk);
        }
        bk.finVol += fin; bk.trades++; bk.saldoFin += signed;
        bk.last = price; bk.qty += qty; bk.vwapFin += fin;
        bk.high = Math.max(bk.high, price);
        bk.low = Math.min(bk.low, price);
        if (side === 'compra') bk.buyFin += fin;
        if (side === 'venda') bk.sellFin += fin;
      }
      /* saldo real por corretora (participante) */
      const buyer = m.buyer != null ? String(f[m.buyer] || '').trim() : '';
      const seller = m.seller != null ?
        String(f[m.seller] || '').trim() : '';
      if (buyer) agg.brokers.set(buyer,
        (agg.brokers.get(buyer) || 0) + qty);
      if (seller) agg.brokers.set(seller,
        (agg.brokers.get(seller) || 0) - qty);
    };
    agg.finish = () => finishAggregator(agg);
    return agg;
  }

  function finishAggregator(agg) {
    const totalBuckets = Math.max(1, agg.buckets.size);
    /* zonas: agrupa níveis vizinhos (faixa de ~0,12% do preço) e
       ranqueia por |saldo financeiro| x persistência no pregão */
    const levels = [...agg.levels.values()]
      .sort((a, b) => a.price - b.price);
    const zones = [];
    for (const lv of levels) {
      const band = Math.max(0.02, lv.price * 0.0012);
      const maxWidth = Math.max(0.05, lv.price * 0.0025);
      const z = zones[zones.length - 1];
      if (z && lv.price - z.hi <= band &&
          lv.price - z.lo <= maxWidth) {
        z.hi = lv.price; z.buyFin += lv.buyFin;
        z.sellFin += lv.sellFin; z.saldoFin += lv.saldoFin;
        z.finVol += lv.finVol; z.qty += lv.qty; z.trades += lv.trades;
        lv.buckets.forEach(b => z.buckets.add(b));
        lv.buyBuckets.forEach(b => z.buyBuckets.add(b));
        lv.sellBuckets.forEach(b => z.sellBuckets.add(b));
        z.wPrice += lv.price * lv.finVol;
      } else {
        zones.push({ lo: lv.price, hi: lv.price, buyFin: lv.buyFin,
          sellFin: lv.sellFin, saldoFin: lv.saldoFin,
          finVol: lv.finVol, qty: lv.qty, trades: lv.trades,
          buckets: new Set(lv.buckets),
          buyBuckets: new Set(lv.buyBuckets),
          sellBuckets: new Set(lv.sellBuckets),
          wPrice: lv.price * lv.finVol });
      }
    }
    zones.forEach(z => {
      z.price = z.finVol ? z.wPrice / z.finVol : (z.lo + z.hi) / 2;
      z.side = z.saldoFin >= 0 ? 'compra' : 'venda';
      const same = z.side === 'compra' ? z.buyBuckets : z.sellBuckets;
      z.persistence = same.size / totalBuckets;
      z.score = Math.abs(z.saldoFin) * (0.45 + z.persistence);
      z.pctFin = agg.finVol ? Math.abs(z.saldoFin) / agg.finVol * 100 : 0;
      delete z.buckets; delete z.buyBuckets; delete z.sellBuckets;
      delete z.wPrice;
    });
    zones.sort((a, b) => b.score - a.score);
    /* absorção: agressão forte de um lado, preço quase não anda */
    const buckets = [...agg.buckets.values()]
      .sort((a, b) => a.startMin - b.startMin);
    const medFin = buckets.length
      ? [...buckets].sort((a, b) => a.finVol - b.finVol)
          [Math.floor(buckets.length / 2)].finVol : 0;
    const absorption = [];
    for (const bk of buckets) {
      if (!bk.finVol || bk.finVol < medFin * 1.3) continue;
      const imbalance = Math.abs(bk.saldoFin) / bk.finVol;
      const range = bk.high - bk.low;
      const move = Math.abs(bk.last - bk.first);
      if (imbalance >= 0.35 && range > 0 &&
          move <= Math.max(range * 0.3, bk.last * 0.001)) {
        const aggressor = bk.saldoFin > 0 ? 'compra' : 'venda';
        absorption.push({
          side: aggressor === 'compra' ? 'venda' : 'compra',
          aggressor, startMin: bk.startMin,
          price: bk.qty ? bk.vwapFin / bk.qty : bk.last,
          saldoFin: bk.saldoFin, finVol: bk.finVol,
          imbalance });
      }
    }
    absorption.sort((a, b) => Math.abs(b.saldoFin) -
      Math.abs(a.saldoFin));
    const peak = buckets.reduce((best, bk) =>
      !best || Math.abs(bk.saldoFin) > Math.abs(best.saldoFin)
        ? bk : best, null);
    const brokers = [...agg.brokers.entries()]
      .map(([code, saldo]) => ({ code, saldo }))
      .sort((a, b) => b.saldo - a.saldo);
    return {
      ticker: agg.ticker, date: agg.date, trades: agg.trades,
      skipped: agg.skipped, buyQty: agg.buyQty, sellQty: agg.sellQty,
      unknownQty: agg.unknownQty,
      auctionTrades: agg.auctionTrades, auctionQty: agg.auctionQty,
      directTrades: agg.directTrades, directQty: agg.directQty,
      saldoQty: agg.buyQty - agg.sellQty, saldoFin: agg.saldoFin,
      finVol: agg.finVol, firstPrice: agg.firstPrice,
      lastPrice: agg.lastPrice, high: agg.high, low: agg.low,
      zones, absorption: absorption.slice(0, 3),
      peak: peak ? { startMin: peak.startMin,
        saldoFin: peak.saldoFin, finVol: peak.finVol } : null,
      topBuyer: brokers[0] || null,
      topSeller: brokers.length ? brokers[brokers.length - 1] : null,
      buckets: buckets.map(bk => ({ startMin: bk.startMin,
        saldoFin: bk.saldoFin, finVol: bk.finVol,
        trades: bk.trades }))
    };
  }

  function parseText(text, ticker) {
    const agg = createAggregator(ticker);
    for (const line of String(text).split(/\r?\n/)) agg.feedLine(line);
    if (!agg._headerSeen) throw new Error('layout');
    return agg.finish();
  }

  /* zip mínimo: primeira entrada .txt/.csv (stored ou deflate) */
  async function unzipFirstText(buf) {
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);
    let off = 0, found = null;
    while (off + 30 <= bytes.length &&
        view.getUint32(off, true) === 0x04034b50) {
      const method = view.getUint16(off + 8, true);
      const compSize = view.getUint32(off + 18, true);
      const nameLen = view.getUint16(off + 26, true);
      const extraLen = view.getUint16(off + 28, true);
      const name = new TextDecoder().decode(
        bytes.subarray(off + 30, off + 30 + nameLen));
      const dataStart = off + 30 + nameLen + extraLen;
      if (/\.(txt|csv)$/i.test(name) && compSize > 0) {
        found = { method, start: dataStart, size: compSize, name };
        break;
      }
      if (!compSize) break;
      off = dataStart + compSize;
    }
    if (!found) throw new Error('zip-sem-txt');
    const comp = bytes.subarray(found.start, found.start + found.size);
    if (found.method === 0) return comp;
    if (found.method === 8 &&
        typeof DecompressionStream !== 'undefined') {
      const stream = new Blob([comp]).stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    throw new Error('zip-metodo');
  }

  async function zipEntry(file) {
    try {
      const head = await file.slice(0, Math.min(file.size, 1 << 20))
        .arrayBuffer();
      const view = new DataView(head);
      const bytes = new Uint8Array(head);
      let off = 0;
      while (off + 30 <= bytes.length &&
          view.getUint32(off, true) === 0x04034b50) {
        const method = view.getUint16(off + 8, true);
        const compSize = view.getUint32(off + 18, true);
        const nameLen = view.getUint16(off + 26, true);
        const extraLen = view.getUint16(off + 28, true);
        const name = new TextDecoder().decode(
          bytes.subarray(off + 30, off + 30 + nameLen));
        const start = off + 30 + nameLen + extraLen;
        if (/\.(txt|csv)$/i.test(name) && compSize > 0)
          return { method, start, size: compSize, name };
        if (!compSize) return null;
        off = start + compSize;
        if (off >= bytes.length) return null;
      }
    } catch (e) { /* cai no caminho antigo */ }
    return null;
  }

  /* leitura em fluxo, sem travar: processa em blocos e cede a tela */
  async function parseFile(file, ticker, onProgress) {
    if (/\.pdf$/i.test(file.name)) throw new Error('pdf');
    let bytes = null, sourceStream = null, zipTotal = 0;
    if (/\.zip$/i.test(file.name)) {
      if (onProgress) onProgress(0.02, 'Abrindo o zip…');
      const entry = await zipEntry(file);
      if (entry && file.slice && file.stream &&
          (entry.method === 0 ||
           (entry.method === 8 &&
            typeof DecompressionStream !== 'undefined'))) {
        /* fluxo: descomprime e lê em blocos, sem montar o .txt
           inteiro (236 MB no arquivo real) na memória do celular */
        const comp = file.slice(entry.start, entry.start + entry.size);
        sourceStream = entry.method === 8
          ? comp.stream().pipeThrough(
              new DecompressionStream('deflate-raw'))
          : comp.stream();
        zipTotal = entry.size;
      } else {
        bytes = await unzipFirstText(await file.arrayBuffer());
      }
    }
    const agg = createAggregator(ticker);
    const total = bytes ? bytes.length : (zipTotal || file.size);
    let done = 0, buffer = '', lines = 0;
    const decoder = new TextDecoder('iso-8859-1');
    const feed = async text => {
      buffer += text;
      const parts = buffer.split('\n');
      buffer = parts.pop();
      for (const part of parts) {
        agg.feedLine(part.replace(/\r$/, ''));
        if (++lines % 30000 === 0) {
          if (onProgress)
            onProgress(Math.min(0.99, done / Math.max(1, total)),
              'Lendo negócios… ' + agg.trades.toLocaleString('pt-BR') +
              ' do ' + ticker);
          await new Promise(r => setTimeout(r, 0));
        }
      }
    };
    if (bytes) {
      const CH = 1 << 20;
      for (let i = 0; i < bytes.length; i += CH) {
        done = Math.min(bytes.length, i + CH);
        await feed(decoder.decode(bytes.subarray(i, done),
          { stream: true }));
      }
    } else if (sourceStream || file.stream) {
      const reader = (sourceStream || file.stream()).getReader();
      for (;;) {
        const { done: eof, value } = await reader.read();
        if (eof) break;
        done += value.length;
        await feed(decoder.decode(value, { stream: true }));
      }
    } else {
      await feed(decoder.decode(
        new Uint8Array(await file.arrayBuffer())));
    }
    buffer += decoder.decode();
    if (buffer.trim()) agg.feedLine(buffer);
    if (!agg._headerSeen) throw new Error('layout');
    if (onProgress) onProgress(1, 'Pronto');
    return agg.finish();
  }

  /* URL direta da tabela Tick by tick para um pregão (ISO) */
  function tableUrl(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const d = m ? m[3] + '-' + m[2] + '-' + m[1] : '';
    return 'https://arquivos.b3.com.br/bdi/tabelas/' + d +
      '?classification=7b1adb82-a8be-4d9d-8fcf-335da462fc25' +
      '&table=TickByTickVariableIncome&lang=en-US';
  }
  return { createAggregator, parseText, parseFile, unzipFirstText,
    parseNumber, parseTime, headerMap, detectSep, tableUrl };
})();
if (typeof globalThis !== 'undefined') globalThis.B3Core = B3Core;

/* ---------- ferramenta no menu lateral + desenho (protótipo) --- */
/* cores DIFERENTES da liquidez (verde/rosa) e da estrutura
   (verde/rosa/âmbar): compra ciano elétrico, venda laranja */
const AGG_COLORS = {
  dark: { compra: '#22D3EE', venda: '#FB923C' },
  light: { compra: '#0E7490', venda: '#C2410C' }
};
let aggCacheKey = '', aggResult = null, aggPanelOpen = false;
/* Ponte Profit Rico -> FlowGraph: coletor local em 127.0.0.1:8766.
   Com ponte e dado fresco do papel, o bloco usa agressao REAL do
   Profit; sem ponte, volta a inferencia rotulada. */
const AGG_BRIDGE_URL = 'http://127.0.0.1:8766/agressao.json';
let aggBridge = null, aggBridgeAt = 0, aggBridgeTimer = null;
function aggBridgeEntry() {
  if (!aggBridge || !aggBridge.papeis) return null;
  const e = aggBridge.papeis[String(state.ticker || '').toUpperCase()];
  if (!e || e.agressao_compra == null || e.agressao_venda == null)
    return null;
  const age = Date.now() / 1000 - (e.atualizado_ts || 0);
  return age < 30 ? e : null;
}
async function pollAggressionBridge() {
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch(AGG_BRIDGE_URL, { signal: ctl.signal,
      cache: 'no-store' });
    clearTimeout(to);
    if (!r.ok) throw new Error('ponte ' + r.status);
    aggBridge = await r.json(); aggBridgeAt = Date.now();
  } catch (e) { aggBridge = null; }
  syncAggressionPanel(aggResult ? aggResult.events.length : null);
  if (state.aggression && state.aggression.on) draw();
}
function startAggressionBridge() {
  if (aggBridgeTimer) return;
  pollAggressionBridge();
  aggBridgeTimer = setInterval(pollAggressionBridge, 2000);
}

function saveAggressionPrefs() {
  try {
    localStorage.setItem('grafico-pro:proto-agressao', JSON.stringify(
      { on: !!state.aggression.on, density: state.aggression.density }));
  } catch (e) {}
}
function loadAggressionPrefs() {
  state.aggression = { on: true, density: 'enxuta' };
  try {
    const p = JSON.parse(
      localStorage.getItem('grafico-pro:proto-agressao') || 'null');
    if (p && typeof p === 'object') {
      if (typeof p.on === 'boolean') state.aggression.on = p.on;
      if (['enxuta', 'normal', 'completa'].includes(p.density))
        state.aggression.density = p.density;
    }
  } catch (e) {}
}

/* ---------- importação B3: estado, rotina e desenho ---------- */
let aggB3 = null, aggB3Busy = false;
const b3PortalUrl = () => B3Core.tableUrl(b3ExpectedSession());
function b3LastImport() {
  try {
    return JSON.parse(localStorage.getItem(
      'grafico-pro:proto-agressao-b3') || 'null');
  } catch (e) { return null; }
}
function b3ExpectedSession() {
  /* a tabela do BDI do pregão sai na noite do próprio dia:
     depois das 19h em dia útil, o esperado é hoje; antes disso,
     o último dia útil anterior (feriados não são conhecidos
     aqui — o selo é só um aviso) */
  const d = new Date();
  if (d.getDay() === 0 || d.getDay() === 6 || d.getHours() < 19)
    do { d.setDate(d.getDate() - 1); }
    while (d.getDay() === 0 || d.getDay() === 6);
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}
function b3IsStale(iso) {
  return !!iso && iso < b3ExpectedSession();
}
const fmtBRL = v => {
  const a = Math.abs(v);
  const s = a >= 1e6 ? (a / 1e6).toFixed(1).replace('.', ',') + ' mi'
    : a >= 1e3 ? (a / 1e3).toFixed(0) + ' mil'
    : a.toFixed(0);
  return (v < 0 ? '−R$ ' : 'R$ ') + s;
};
const fmtHourMin = startMin =>
  String(Math.floor(startMin / 60)).padStart(2, '0') + 'h' +
  String(startMin % 60).padStart(2, '0');
function b3SummaryHtml(r) {
  const buy = r.zones.find(z => z.side === 'compra');
  const sell = r.zones.find(z => z.side === 'venda');
  const zoneTxt = z => z
    ? fmt(z.price) + ' · saldo ' + fmtBRL(z.saldoFin) + ' (' +
      fmt(z.pctFin, 1).replace('.', ',') + '% do financeiro)'
    : '—';
  return '<b>' + r.ticker + ' · pregão ' +
    (r.date ? r.date.br : '?') + '</b> · ' +
    r.trades.toLocaleString('pt-BR') + ' negócios reais<br>' +
    'Saldo estimado: <b>' + fmtBRL(r.saldoFin) + '</b> · ' +
    'financeiro ' + fmtBRL(r.finVol) + '<br>' +
    '<span class="agg-buy">Maior zona compradora:</span> ' +
    zoneTxt(buy) + '<br>' +
    '<span class="agg-sell">Maior zona vendedora:</span> ' +
    zoneTxt(sell) + '<br>' +
    (r.peak ? 'Maior agressão: ' + fmtHourMin(r.peak.startMin) +
      '–' + fmtHourMin(r.peak.startMin + 15) + ' · saldo ' +
      fmtBRL(r.peak.saldoFin) + '<br>' : '') +
    (r.topBuyer && r.topBuyer.saldo > 0
      ? 'Corretora mais compradora: cód. ' + r.topBuyer.code +
        ' (+' + fmt(r.topBuyer.saldo, 0) + ' ações) · ' +
        'mais vendedora: cód. ' + r.topSeller.code + ' (' +
        fmt(r.topSeller.saldo, 0) + ')<br>' : '') +
    (r.directQty ? 'Negócios diretos fora do saldo: ' +
      fmt(r.directQty, 0) + ' ações em ' +
      fmt(r.directTrades, 0) + ' negócios.<br>' : '') +
    (r.auctionQty ? 'Leilão de fechamento fora do saldo: ' +
      fmt(r.auctionQty, 0) + ' ações em ' +
      fmt(r.auctionTrades, 0) + ' negócios.<br>' : '') +
    '<span style="color:var(--mut)">Lado do agressor estimado ' +
    'pela tick rule — o arquivo da B3 não traz esse campo. ' +
    'Zonas ranqueadas por saldo financeiro × persistência.</span>';
}
async function importB3File(file) {
  const status = document.getElementById('aggB3Status');
  const bar = document.getElementById('aggB3Bar');
  const ticker = String(state.ticker || '').toUpperCase();
  aggB3Busy = true;
  if (bar) { bar.hidden = false; bar.value = 0; }
  try {
    const r = await B3Core.parseFile(file, ticker, (p, msg) => {
      if (bar) bar.value = Math.round(p * 100);
      if (status) status.textContent = msg;
    });
    if (!r.trades) {
      if (status) status.textContent = 'Não achei negócios de ' +
        ticker + ' nesse arquivo. Confira se baixou o CSV da ' +
        'tabela “Tick by tick” (Negócio a negócio) do pregão ' +
        'certo, com esse ticker digitado, e se o papel aberto ' +
        'é o que você quer analisar.';
      return;
    }
    aggB3 = r;
    try {
      localStorage.setItem('grafico-pro:proto-agressao-b3',
        JSON.stringify({ ticker: r.ticker,
          date: r.date ? r.date.iso : null,
          importedAt: new Date().toISOString() }));
    } catch (e) {}
    if (status) status.innerHTML = b3SummaryHtml(r);
  } catch (e) {
    if (status) status.textContent = e && e.message === 'pdf'
      ? 'Esse é o PDF do Boletim Diário — ele não serve aqui. ' +
        'No BDI, abra Equities > Summary of equities, campo ' +
        'Table = Tick by tick, digite o ticker e baixe o CSV ' +
        'pelo link da data em “History of the last 20 business ' +
        'days”.'
      : 'Não consegui ler esse arquivo. Baixe o CSV da tabela ' +
        '“Tick by tick” no BDI da B3 e tente de novo.';
  } finally {
    aggB3Busy = false;
    if (bar) bar.hidden = true;
    syncAggressionPanel(aggResult ? aggResult.events.length : null);
    draw();
  }
}
function b3RoutineHtml() {
  const last = b3LastImport();
  const exp = b3ExpectedSession().split('-');
  const expectedName = exp[2] + '-' + exp[1] + '-' + exp[0];
  const stale = last && b3IsStale(last.date);
  return '<div class="agg-row" style="margin-top:8px">' +
    '<a class="agg-import-btn" href="' + b3PortalUrl() +
    '" target="_blank" rel="noopener" ' +
    'style="text-decoration:none">↗ Abrir Tick by tick na B3 (' +
    expectedName + ')</a>' +
    '<label class="agg-import-btn">📥 Importar arquivo da B3' +
    '<input id="aggB3Import" type="file" ' +
    'accept=".zip,.txt,.csv,text/plain,text/csv" hidden></label>' +
    (aggB3 ? '<button type="button" id="aggB3Clear" ' +
      'class="agg-clear">Limpar</button>' : '') + '</div>' +
    '<progress id="aggB3Bar" max="100" value="0" hidden ' +
    'style="width:100%;height:8px;margin-top:6px"></progress>' +
    '<div id="aggB3Status" style="margin-top:6px">' +
    (aggB3 ? b3SummaryHtml(aggB3)
      : last ? 'Última importação: ' + last.ticker + ' · pregão ' +
          (last.date ? last.date.split('-').reverse().join('/') : '?') +
          (stale ? ' — <b>arquivo desatualizado</b>, já deve haver ' +
            'pregão mais recente.' : '.')
        : 'Nenhum arquivo importado ainda.') + '</div>' +
    '<p style="margin:8px 0 0;color:var(--mut)">O download é ' +
    'manual por regra da B3; o resto a aplicação faz sozinha.</p>' +
    '<ol class="agg-steps">' +
    '<li>Toque em <b>Abrir Tick by tick na B3</b>: abre direto ' +
    'na tabela do pregão ' + expectedName + '. Confira o campo ' +
    '<b>Initial Date</b> (data inicial) — o site pode avançar ' +
    'a data. Se cair na tela <b>Download</b>, volte e use o ' +
    'menu superior: <b>Equities</b> (Renda variável) &gt; ' +
    '<b>Summary of equities</b> (Resumo de ações), campo ' +
    '<b>Table</b> (Tabela) = <b>Tick by tick</b> ' +
    '(Negócio a negócio).</li>' +
    '<li>Digite o ticker <b>' +
    String(state.ticker || '').toUpperCase() + '</b> e, em ' +
    '<b>History of the last 20 business days</b> (Histórico ' +
    'dos últimos 20 dias úteis), toque no link da data do ' +
    'pregão para baixar o <b>CSV</b> — não é o PDF do ' +
    'boletim.</li>' +
    '<li>Volte aqui e toque em <b>Importar arquivo da B3</b> ' +
    '(ou arraste o .csv para este painel). Tudo é lido só ' +
    'neste aparelho. Confira as zonas ciano/laranja e o ' +
    'resumo acima. Rotina: baixar → importar → conferir zonas.</li></ol>';
}
function drawB3Zones(col, light, blockH, labels) {
  const cap = { enxuta: 2, normal: 3, completa: 4 }
    [state.aggression.density] || 2;
  const kept = [];
  ['compra', 'venda'].forEach(side => {
    kept.push(...aggB3.zones.filter(z => z.side === side)
      .slice(0, cap));
  });
  const liq = (window.__liquidityInfo || {}).levels || [];
  const struct = (window.__structureInfo || {}).events || [];
  const confluent = price =>
    liq.some(l => Math.abs(l.price - price) / price < 0.003) ||
    struct.some(e => Math.abs(e.level - price) / price < 0.003);
  let count = 0;
  kept.forEach(z => {
    const y = geom.Y(z.price);
    if (y < -40 || y > geom.priceH + 40) return;
    count++;
    const color = col[z.side];
    const conf = confluent(z.price);
    const top = z.side === 'compra' ? y - blockH : y;
    ctx.globalAlpha = 0.10 + Math.min(0.14, z.persistence * 0.16);
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(0, top, geom.plotW, blockH, 5);
    else ctx.rect(0, top, geom.plotW, blockH);
    ctx.fill();
    ctx.globalAlpha = conf ? 1 : 0.8;
    ctx.strokeStyle = color; ctx.lineWidth = conf ? 2 : 1.3;
    ctx.beginPath(); ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(geom.plotW, Math.round(y) + 0.5); ctx.stroke();
    labels.push({ y, top, color,
      text: (conf ? '◆ ' : '') + 'B3 ' + z.side + ' · ' +
        fmt(z.price) + ' · saldo ' + fmtBRL(z.saldoFin) + ' · ' +
        fmt(z.pctFin, 1).replace('.', ',') + '%' });
  });
  aggB3.absorption.slice(0, 2).forEach(ab => {
    const y = geom.Y(ab.price);
    if (y < -40 || y > geom.priceH + 40) return;
    count++;
    const color = col[ab.side];
    const top = ab.side === 'compra' ? y - blockH : y;
    ctx.globalAlpha = 0.07; ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(0, top, geom.plotW, blockH, 5);
    else ctx.rect(0, top, geom.plotW, blockH);
    ctx.fill();
    ctx.globalAlpha = 0.6; ctx.strokeStyle = color; ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(geom.plotW, Math.round(y) + 0.5); ctx.stroke();
    ctx.setLineDash([]);
    labels.push({ y, top, color,
      text: 'Absorção B3 ' + ab.side + ' · ' + fmt(ab.price) +
        ' · ' + fmtHourMin(ab.startMin) });
  });
  return count;
}

function aggressionStyle() {
  if (document.getElementById('aggStyle')) return;
  const st = document.createElement('style');
  st.id = 'aggStyle';
  st.textContent =
    '#aggRailBtn{position:relative}' +
    '#aggRailBtn.on{color:#22D3EE}' +
    '#aggRailBtn.on::after{content:"";position:absolute;right:3px;top:3px;' +
    'width:6px;height:6px;border-radius:50%;background:#22D3EE}' +
    '#aggPanel{position:absolute;left:10px;bottom:10px;z-index:10;' +
    'max-width:min(320px,calc(100% - 20px));overflow-y:auto;' +
    'border-radius:12px;border:1px solid var(--line);' +
    'background:color-mix(in srgb,var(--panel) 86%,transparent);' +
    'backdrop-filter:blur(8px);color:var(--txt);' +
    'font:400 11.5px/1.5 Inter,sans-serif;' +
    'box-shadow:0 8px 24px rgba(0,0,0,.22)}' +
    '#aggPanel[hidden]{display:none}' +
    '#aggPanelHead{display:flex;align-items:center;gap:7px;width:100%;' +
    'border:0;background:none;color:var(--txt);cursor:pointer;' +
    'font:600 11.5px Inter,sans-serif;padding:0 12px;min-height:34px;' +
    'text-align:left}' +
    '#aggPanelHead .agg-chev{margin-left:auto;color:var(--mut);' +
    'font-size:13px}' +
    '#aggCount{color:var(--mut);font-weight:400}' +
    '#aggPanel .agg-buy{color:#22D3EE}' +
    '#aggPanel .agg-sell{color:#FB923C}' +
    '#aggPanelBody{padding:0 12px 10px}' +
    '#aggPanelBody p{margin:0 0 8px;color:var(--mut)}' +
    '#aggPanelBody .agg-buy,#aggPanelBody .agg-sell{font-weight:700}' +
    '#aggPanel .agg-row{display:flex;align-items:center;gap:6px;' +
    'flex-wrap:wrap;color:var(--mut)}' +
    '#aggPanel .agg-seg{display:inline-flex;border:1px solid var(--line);' +
    'border-radius:999px;overflow:hidden}' +
    '#aggPanel .agg-seg button{border:0;background:transparent;' +
    'color:var(--mut);font:600 11px Inter,sans-serif;padding:0 10px;' +
    'min-height:30px;cursor:pointer}' +
    '#aggPanel .agg-import-btn{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border:1px solid #22D3EE;border-radius:999px;color:#22D3EE;font-weight:700;cursor:pointer}' +
    '#aggPanel .agg-clear{min-height:44px;border:0;background:none;color:var(--mut);cursor:pointer;text-decoration:underline}' +
    '#aggPanel .agg-steps{margin:8px 0 0;padding-left:18px;color:var(--mut)}' +
    '#aggPanel .agg-steps li{margin:3px 0}' +
    '#aggPanel a{color:#22D3EE}' +
    '#aggPanel .agg-seg button.on{color:#22D3EE;' +
    'box-shadow:inset 0 -2px 0 #22D3EE}' +
    '@media(max-width:900px){' +
    '#aggRailBtn{width:40px;height:44px;min-height:44px}' +
    '#aggPanel{left:62px;right:8px;max-width:min(430px,calc(100% - 70px))}' +
    '#aggPanelHead{min-height:44px}' +
    '#aggPanel .agg-seg button{min-height:40px;padding:0 12px}}';
  document.head.appendChild(st);
}
function aggressionPanel() {
  let panel = document.getElementById('aggPanel');
  if (panel) return panel;
  panel = document.createElement('div');
  panel.id = 'aggPanel'; panel.hidden = true;
  panel.innerHTML =
    '<button id="aggPanelHead" aria-expanded="false" ' +
    'aria-label="Legenda da agressão de grandes players">' +
    '<span>⚡ Agressão</span>' +
    '<span class="agg-buy">compra</span>' +
    '<span class="agg-sell">venda</span>' +
    '<span id="aggCount"></span>' +
    '<span id="aggSeal" style="color:var(--mut);font-weight:600"></span>' +
    '<span class="agg-chev" aria-hidden="true">⌄</span></button>' +
    '<div id="aggPanelBody" hidden>' +
    '<p><span class="agg-buy">Agressão compra</span> (ciano) e ' +
    '<span class="agg-sell">venda</span> (laranja): onde volume ' +
    'relativo alto deslocou o preço e fechou no extremo — ' +
    'inferência de fluxo institucional. Tracejado = absorção ' +
    '(volume alto, pouco deslocamento, pavio de rejeição). ' +
    '<b>Não é leitura real de agressão</b>: sem tick a tick nem ' +
    'book, não dá para identificar grande player; isso exigiria ' +
    'feed negócio a negócio. Não é garantia nem recomendação.</p>' +
    '<div class="agg-row"><span>Densidade</span>' +
    '<span class="agg-seg" role="group" ' +
    'aria-label="Densidade das marcas de agressão">' +
    ['enxuta', 'normal', 'completa'].map(d =>
      '<button type="button" data-agg-density="' + d + '">' +
      d[0].toUpperCase() + d.slice(1) + '</button>').join('') +
    '</span></div>' +
    '<div id="aggB3Box"></div>' +
    '<div class="agg-row" style="margin-top:8px">' +
    '<span id="aggBridgeInfo">Ponte Profit: procurando em ' +
    '127.0.0.1:8766…</span>' +
    '<label style="cursor:pointer;text-decoration:underline">' +
    'Importar JSON<input id="aggImport" type="file" ' +
    'accept="application/json" hidden></label></div></div>';
  const wrap = document.getElementById('wrap');
  if (wrap) wrap.appendChild(panel);
  panel.addEventListener('dragover', e => {
    e.preventDefault(); panel.style.outline = '2px dashed #22D3EE';
  });
  panel.addEventListener('dragleave', () => {
    panel.style.outline = '';
  });
  panel.addEventListener('drop', e => {
    e.preventDefault(); panel.style.outline = '';
    const f = e.dataTransfer && e.dataTransfer.files[0];
    if (f) { aggPanelOpen = true; importB3File(f); }
  });
  panel.querySelector('#aggPanelHead').onclick = () => {
    aggPanelOpen = !aggPanelOpen; syncAggressionPanel();
  };
  const imp = panel.querySelector('#aggImport');
  if (imp) imp.onchange = async () => {
    try {
      aggBridge = JSON.parse(await imp.files[0].text());
      aggBridgeAt = Date.now();
      syncAggressionPanel(aggResult ? aggResult.events.length : null);
      draw();
    } catch (e) {}
  };
  panel.querySelectorAll('[data-agg-density]').forEach(b => {
    b.onclick = () => {
      state.aggression.density = b.dataset.aggDensity;
      aggCacheKey = ''; saveAggressionPrefs();
      syncAggressionPanel(); draw();
    };
  });
  return panel;
}
function syncAggressionPanel(count) {
  const panel = aggressionPanel();
  panel.hidden = !state.aggression.on;
  /* empilha acima dos painéis de liquidez e estrutura */
  const base = innerWidth <= 900 ? 8 : 10;
  let bottom = base;
  ['liqPanel', 'structPanel'].forEach(id => {
    const p = document.getElementById(id);
    if (p && !p.hidden) bottom += p.offsetHeight + 8;
  });
  panel.style.bottom = bottom + 'px';
  panel.style.maxHeight = 'calc(100% - ' + (bottom + base) + 'px)';
  panel.querySelector('#aggPanelHead')
    .setAttribute('aria-expanded', String(aggPanelOpen));
  panel.querySelector('#aggPanelBody').hidden = !aggPanelOpen;
  panel.querySelector('.agg-chev').textContent =
    aggPanelOpen ? '⌃' : '⌄';
  const c = document.getElementById('aggCount');
  if (c && count != null) c.textContent = '· ' + count;
  const entry = typeof state !== 'undefined' ? aggBridgeEntry() : null;
  const seal = document.getElementById('aggSeal');
  const b3on = aggB3 && aggB3.ticker ===
    String(state.ticker || '').toUpperCase();
  if (seal) seal.textContent = b3on
    ? '· Negócios reais B3 · ' + (aggB3.date ? aggB3.date.br : '') +
      (b3IsStale(aggB3.date && aggB3.date.iso)
        ? ' · desatualizado' : '')
    : entry ? '· Agressão real · Profit' : '· inferência';
  const b3box = document.getElementById('aggB3Box');
  if (b3box && !aggB3Busy) {
    const key = (aggB3 ? aggB3.ticker + aggB3.trades : 'none') +
      '|' + JSON.stringify(b3LastImport()) + '|' +
      b3ExpectedSession() + '|' +
      String(state.ticker || '').toUpperCase();
    if (b3box.dataset.key !== key) {
      b3box.dataset.key = key;
      b3box.innerHTML = b3RoutineHtml();
      const inp = b3box.querySelector('#aggB3Import');
      if (inp) inp.onchange = () => {
        if (inp.files[0]) importB3File(inp.files[0]);
      };
      const clr = b3box.querySelector('#aggB3Clear');
      if (clr) clr.onclick = () => {
        aggB3 = null; b3box.dataset.key = '';
        syncAggressionPanel(aggResult ? aggResult.events.length : null);
        draw();
      };
    }
  }
  const info = document.getElementById('aggBridgeInfo');
  if (info) info.textContent = entry
    ? 'Ponte Profit conectada: compra ' + fmt(entry.agressao_compra, 0) +
      ' · venda ' + fmt(entry.agressao_venda, 0) + ' · saldo ' +
      fmt(entry.saldo, 0) + ' (acumulado do dia, tempo real).'
    : 'Ponte Profit: não conectada — marcas por inferência. ' +
      'Rode iniciar-ponte.bat no PC do Profit.';
  const imp = panel.querySelector('#aggImport');
  if (imp) imp.onchange = async () => {
    try {
      aggBridge = JSON.parse(await imp.files[0].text());
      aggBridgeAt = Date.now();
      syncAggressionPanel(aggResult ? aggResult.events.length : null);
      draw();
    } catch (e) {}
  };
  panel.querySelectorAll('[data-agg-density]').forEach(b => {
    const on = b.dataset.aggDensity === state.aggression.density;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const btn = document.getElementById('aggRailBtn');
  if (btn) {
    btn.classList.toggle('on', state.aggression.on);
    btn.setAttribute('aria-pressed', String(state.aggression.on));
  }
}
function toggleAggression() {
  state.aggression.on = !state.aggression.on;
  saveAggressionPrefs();
  syncAggressionPanel(aggResult ? aggResult.events.length : null);
  draw();
}
function aggressionRailBtn() {
  const rail = document.getElementById('toolrail');
  if (!rail || document.getElementById('aggRailBtn')) return;
  const wrap = document.createElement('div');
  wrap.className = 'railbtn-wrap';
  wrap.innerHTML =
    '<button class="toolbtn' + (state.aggression.on ? ' on' : '') +
    '" id="aggRailBtn" title="Agressão — grandes players (protótipo)" ' +
    'aria-label="Agressão — grandes players (protótipo)" ' +
    'aria-pressed="' + state.aggression.on + '">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ' +
    'aria-hidden="true"><path d="M13 2.5 4.5 13.5H11l-1 8L18.5 10H12z"/>' +
    '</svg><span class="tlabel">Agressão — grandes players ' +
    '(protótipo)</span></button>';
  const struct = document.getElementById('structRailBtn');
  const anchor = struct ? struct.closest('.railbtn-wrap') : null;
  if (anchor && anchor.nextSibling)
    rail.insertBefore(wrap, anchor.nextSibling);
  else if (anchor) rail.appendChild(wrap);
  else rail.appendChild(wrap);
  wrap.querySelector('#aggRailBtn').onclick = e => {
    e.stopPropagation(); toggleAggression();
  };
}
function aggressionResult() {
  const bars = state.bars;
  if (!bars.length) return { events: [], cap: 2, atr: 0 };
  const last = bars[bars.length - 1];
  const key = [state.ticker, state.tf, bars.length, last.t, last.c,
    state.aggression.density].join('|');
  if (key !== aggCacheKey) {
    aggCacheKey = key;
    aggResult = AggressionCore.compute(bars,
      { density: state.aggression.density, tf: state.tf });
    syncAggressionPanel(aggResult.events.length);
  }
  return aggResult;
}
function drawAggression() {
  const info = { on: !!state.aggression.on,
    density: state.aggression.density, count: 0, events: [],
    rail: !!document.getElementById('aggRailBtn'), blockH: 0 };
  window.__aggressionInfo = info;
  if (!state.aggression.on || !geom || !state.bars.length) {
    const panel = document.getElementById('aggPanel');
    if (panel) panel.hidden = true;
    return;
  }
  const res = aggressionResult();
  const bridge = aggBridgeEntry();
  info.bridge = bridge ? { fonte: bridge.fonte,
    compra: bridge.agressao_compra, venda: bridge.agressao_venda,
    saldo: bridge.saldo, ultimo: bridge.ultimo } : null;
  const light = themeDerived().light;
  const col = light ? AGG_COLORS.light : AGG_COLORS.dark;
  const b3on = aggB3 && aggB3.ticker ===
    String(state.ticker || '').toUpperCase();
  info.b3 = b3on ? { date: aggB3.date, trades: aggB3.trades,
    saldoFin: aggB3.saldoFin, zones: aggB3.zones.length,
    stale: b3IsStale(aggB3.date && aggB3.date.iso) } : null;
  const visible = (bridge || b3on) ? [] : res.events.filter(ev => {
    const y = geom.Y(ev.price);
    return ev.idx >= geom.start - 2 && ev.idx < geom.end + 2 &&
      y > -40 && y < geom.priceH + 40;
  });
  info.count = visible.length;
  info.events = visible.map(ev => ({ side: ev.side, kind: ev.kind,
    idx: ev.idx, price: ev.price, relVol: +ev.relVol.toFixed(2),
    strength: ev.strength, breakout: ev.breakout }));
  syncAggressionPanel(res.events.length);
  /* bloco maior, como o da liquidez: faixa alta e translúcida
     ao redor da zona do candle, do evento até a borda direita */
  const atrPx = Math.abs(geom.Y(res.atr) - geom.Y(0)) || 24;
  const blockH = Math.max(26, Math.min(42, atrPx * 0.75));
  info.blockH = Math.round(blockH);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, geom.plotW, geom.priceH); ctx.clip();
  const labels = [];
  visible.forEach(ev => {
    const y = geom.Y(ev.price);
    const color = col[ev.side];
    const absorption = ev.kind === 'absorcao';
    const minW = Math.min(170, geom.plotW * 0.45);
    let x0 = geom.X(ev.idx);
    x0 = Math.max(0, Math.min(x0, geom.plotW - minW));
    const top = ev.side === 'compra' ? y - blockH : y;
    ctx.globalAlpha = (absorption ? 0.07 : 0.10) + ev.strength * 0.03;
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x0, top, geom.plotW - x0, blockH, 5);
    else ctx.rect(x0, top, geom.plotW - x0, blockH);
    ctx.fill();
    ctx.globalAlpha = absorption ? 0.55 : 0.75;
    ctx.strokeStyle = color; ctx.lineWidth = 1.2;
    ctx.setLineDash(absorption ? [4, 4] : []);
    ctx.beginPath();
    ctx.moveTo(x0, Math.round(y) + 0.5);
    ctx.lineTo(geom.plotW, Math.round(y) + 0.5);
    ctx.stroke(); ctx.setLineDash([]);
    /* ponto no candle do evento */
    ctx.globalAlpha = 0.95; ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(Math.max(3, Math.min(geom.plotW - 3, geom.X(ev.idx))),
      y, 2.6, 0, Math.PI * 2);
    ctx.fill();
    labels.push({ ev, y, top, color,
      text: (absorption ? 'Absorção ' : 'Agressão ') + ev.side +
        ' · ' + fmt(ev.price) + ' · vol ' +
        fmt(ev.relVol, 1).replace('.', ',') + 'x' });
  });
  if (b3on) info.count = drawB3Zones(col, light, blockH, labels);
  ctx.font = '600 9.5px Inter,sans-serif';
  labels.sort((a, b) => a.y - b.y);
  let prevBottom = -Infinity;
  labels.forEach(lb => {
    lb.w = ctx.measureText(lb.text).width + 12; lb.h = 15;
    lb.x = Math.max(4, geom.plotW - lb.w - 5);
    lb.topL = Math.max(2, Math.min(geom.priceH - lb.h - 2,
      lb.top + (blockH - lb.h) / 2));
    if (lb.topL < prevBottom + 3) lb.topL = prevBottom + 3;
    if (lb.topL + lb.h > geom.priceH - 2)
      lb.topL = geom.priceH - lb.h - 2;
    prevBottom = lb.topL + lb.h;
  });
  for (let i = labels.length - 2; i >= 0; i--) {
    const maxTop = labels[i + 1].topL - labels[i].h - 3;
    if (labels[i].topL > maxTop) labels[i].topL = Math.max(2, maxTop);
  }
  labels.forEach(lb => {
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = light ? '#FFFFFF' : '#0B1220';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(lb.x, lb.topL, lb.w, lb.h, 7);
    else ctx.rect(lb.x, lb.topL, lb.w, lb.h);
    ctx.fill();
    ctx.strokeStyle = lb.color; ctx.lineWidth = 1; ctx.stroke();
    ctx.globalAlpha = 1; ctx.fillStyle = lb.color;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(lb.text, lb.x + 6, lb.topL + lb.h / 2 + 0.5);
  });
  if (bridge) {
    const price = bridge.ultimo || state.bars[state.bars.length - 1].c;
    const y = geom.Y(price);
    const side = (bridge.saldo || 0) >= 0 ? 'compra' : 'venda';
    const color = col[side];
    const top = side === 'compra' ? y - blockH : y;
    ctx.globalAlpha = 0.16; ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(0, top, geom.plotW, blockH, 5);
    else ctx.rect(0, top, geom.plotW, blockH);
    ctx.fill();
    ctx.globalAlpha = 0.9; ctx.strokeStyle = color; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(geom.plotW, Math.round(y) + 0.5); ctx.stroke();
    const text = 'Agressão real ' + side + ' · ' + fmt(price) +
      ' · compra ' + fmt(bridge.agressao_compra, 0) + ' · venda ' +
      fmt(bridge.agressao_venda, 0) + ' · saldo ' + fmt(bridge.saldo, 0);
    ctx.font = '600 9.5px Inter,sans-serif';
    const w = Math.min(geom.plotW - 8, ctx.measureText(text).width + 12);
    const x = Math.max(4, geom.plotW - w - 5);
    const ty = Math.max(2, Math.min(geom.priceH - 17,
      top + (blockH - 15) / 2));
    ctx.globalAlpha = 0.94;
    ctx.fillStyle = light ? '#FFFFFF' : '#0B1220';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, ty, w, 15, 7);
    else ctx.rect(x, ty, w, 15);
    ctx.fill(); ctx.strokeStyle = color; ctx.stroke();
    ctx.globalAlpha = 1; ctx.fillStyle = color;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 6, ty + 8);
    info.count = 1;
  }
  ctx.restore();
}

if (typeof document !== 'undefined' && typeof state !== 'undefined') {
  loadAggressionPrefs();
  aggressionStyle();
  aggressionPanel();
  syncAggressionPanel(null);
  aggressionRailBtn();
  startAggressionBridge();
  /* o trilho é reconstruído a cada buildControls: reinsere o botão */
  const rail = document.getElementById('toolrail');
  if (rail && typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => aggressionRailBtn())
      .observe(rail, { childList: true });
  }
  /* desenha junto do gráfico sem tocar no motor oficial */
  if (typeof draw === 'function' && !draw.__aggWrapped) {
    const origDraw = draw;
    const wrapped = function () { origDraw(); drawAggression(); };
    wrapped.__aggWrapped = true;
    draw = wrapped;
  }
}
