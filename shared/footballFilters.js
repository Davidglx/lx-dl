const WOMENS_TERMS = /\b(women|woman|womens|women's|ladies|lady|female|feminine|féminine|feminin|femenil|femenina|femenino|feminino|feminina|femminile|frauen|damen|femmes|kvindeliga|nadeshiko|toppserien|damallsvenskan|nwsl|wsl)\b/i;
const WOMENS_LEAGUES = /\b(liga f|we league|wk league|liga mx f|premier 15s|elisabetta|ursula)\b/i;
const WOMENS_SUFFIX = /(?:^|[\s._-])(?:w|f)(?:\s*u-?\d{1,2})?$/i;

const footballText = entry => {
  if (typeof entry === 'string') return entry;
  if (!entry || typeof entry !== 'object') return '';
  return [entry.league, entry.competition, entry.home, entry.away, entry.name, entry.home_team, entry.away_team]
    .filter(Boolean)
    .join(' ');
};

export function isWomensFootball(entry) {
  const text = footballText(entry).normalize('NFKD').replace(/[\u0300-\u036f]/g, ' ');
  return WOMENS_TERMS.test(text) || WOMENS_LEAGUES.test(text) || WOMENS_SUFFIX.test(text.trim());
}

export const mensFootballOnly = items => (items || []).filter(item => !isWomensFootball(item));
