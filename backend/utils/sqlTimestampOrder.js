function sqlTimestampOrder(expression) {
  const value = `trim(CAST(${expression} AS TEXT))`;
  const firstSlash = `instr(${value}, '/')`;
  const afterMonth = `substr(${value}, ${firstSlash} + 1)`;
  const secondSlash = `instr(${afterMonth}, '/')`;
  const month = `CAST(substr(${value}, 1, ${firstSlash} - 1) AS INTEGER)`;
  const day = `CAST(substr(${afterMonth}, 1, ${secondSlash} - 1) AS INTEGER)`;
  const yearAndTime = `substr(${afterMonth}, ${secondSlash} + 1)`;
  const normalizedMdy = `substr(${yearAndTime}, 1, 4) || '-'
    || printf('%02d', ${month}) || '-'
    || printf('%02d', ${day}) || substr(${yearAndTime}, 5)`;

  return `CASE
    WHEN ${firstSlash} > 0 AND ${secondSlash} > 0
      THEN julianday(${normalizedMdy})
    ELSE julianday(${value})
  END`;
}

module.exports = { sqlTimestampOrder };