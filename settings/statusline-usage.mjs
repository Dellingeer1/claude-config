// Status line en una sola línea: modelo · esfuerzo │ 5h │ contexto │ semana.
// Claude Code entrega un JSON por stdin; usamos model.*, effort.*, rate_limits.* y context_window.*.
// Cada bloque tiene la misma forma: etiqueta + barra + porcentaje (+ dato extra opcional).
let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let data = {};
  try { data = JSON.parse(raw); } catch {}

  const RESET = '\x1b[0m', DIM = '\x1b[2m', BOLD = '\x1b[1m';
  const rgb = (r, g, b) => `\x1b[38;2;${r};${g};${b}m`;
  const ORANGE = rgb(217, 119, 87);   // anaranjado Claude
  const RED = rgb(230, 80, 70);
  const TRACK = rgb(80, 80, 80);
  const SEP = `   ${TRACK}│${RESET}   `;
  const GREEN = rgb(120, 190, 120);
  // Las barras van siempre en anaranjado; el color con significado está solo en el porcentaje.
  const signal = (p) => (p >= 80 ? RED : p >= 60 ? ORANGE : GREEN);    // semáforo de los porcentajes

  const BAR = 10;   // todas las barras del mismo ancho

  const bar = (p) => {
    const filled = Math.max(0, Math.min(BAR, Math.round((p / 100) * BAR)));
    return `${ORANGE}${'━'.repeat(filled)}${TRACK}${'─'.repeat(BAR - filled)}${RESET}`;
  };

  const block = (label, pct, extra = '', labelColor = ORANGE) => {
    const p = Math.round(pct);
    return `${labelColor}${label}${RESET} ${bar(p)} ${signal(p)}${BOLD}${p}%${RESET}${extra ? ` ${extra}` : ''}`;
  };

  const countdown = (epoch) => {
    const mins = Math.max(0, Math.round((epoch * 1000 - Date.now()) / 60000));
    const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
    if (d > 0) return `${d}d ${String(h).padStart(2, '0')}h`;
    return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
  };

  const parts = [];

  // Modelo y esfuerzo
  const EFFORT = { low: 'bajo', medium: 'medio', high: 'alto', xhigh: 'muy alto', max: 'máximo' };
  if (data.model?.display_name) {
    let head = `${ORANGE}${BOLD}${data.model.display_name}${RESET}`;
    if (data.effort?.level) head += ` ${DIM}${EFFORT[data.effort.level] || data.effort.level}${RESET}`;
    if (data.fast_mode) head += ` ${ORANGE}⚡${RESET}`;
    parts.push(head);
  }

  // Límites de uso. Claude Code los entrega recién tras la primera respuesta de la sesión.
  const rl = data.rate_limits || {};
  if (rl.five_hour?.used_percentage != null) {
    const r = rl.five_hour.resets_at;
    parts.push(block('5 horas', rl.five_hour.used_percentage, r ? `${DIM}${countdown(r)}${RESET}` : ''));
  } else {
    parts.push(`${ORANGE}5 horas${RESET} ${DIM}se mostrará con tu próximo mensaje${RESET}`);
  }

  // Contexto de la sesión
  // Siempre visible: sin datos (sesión nueva o recién compactada) se muestra en 0.
  {
    const cw = data.context_window || {};
    const used = Math.round(cw.used_percentage ?? 0);
    const extra = [];
    if (cw.context_window_size) {
      const k = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}k`);
      const u = cw.current_usage || {};
      const tokens = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
      extra.push(`${DIM}${k(tokens)}/${k(cw.context_window_size)}${RESET}`);
    }
    if (used >= 80) extra.push(`${RED}⚠ /clear${RESET}`);
    else if (used >= 60) extra.push(`${ORANGE}→ /compact${RESET}`);
    parts.push(block('Contexto', used, extra.join(' ')));
  }

  // Límite semanal, al final (a la derecha)
  if (rl.seven_day?.used_percentage != null) {
    const r = rl.seven_day.resets_at;
    parts.push(block('Semana', rl.seven_day.used_percentage, r ? `${DIM}${countdown(r)}${RESET}` : ''));
  }

  console.log(parts.join(SEP));
});
