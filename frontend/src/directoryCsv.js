export const csvTemplates = {
  faculty: { headers: ['userId', 'name', 'emailNormalized', 'password'], example: ['FAC001', 'Example Faculty', 'faculty@example.com', 'ChangeThisPassword123!'] },
  students: { headers: ['userId', 'name', 'emailNormalized', 'password', 'parentName', 'parentEmail'], example: ['STU001', 'Example Student', 'student@example.com', 'ChangeThisPassword123!', 'Example Parent', 'parent@example.com'] },
  courses: { headers: ['code', 'name'], example: ['COURSE001', 'Example Course'] },
  batches: { headers: ['batchCode', 'courseCode', 'facultyUserId', 'mode', 'locationOrLink'], example: ['BATCH001', 'COURSE001', 'FAC001', 'ONLINE', 'https://example.com/class'] }
};

const csvCell = value => `"${value.replaceAll('"', '""')}"`;
export function templateCsv(section) {
  const { headers, example } = csvTemplates[section];
  return [headers, example].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function parseDirectoryCsv(text, section) {
  const rows = []; let row = []; let cell = ''; let quoted = false; let closed = false; let line = 1; let rowLine = 1;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') { quoted = false; closed = true; }
      else { cell += ch; if (ch === '\n') line++; }
    } else if (ch === ',' || ch === '\r' || ch === '\n') {
      row.push(cell); cell = ''; closed = false;
      if (ch !== ',') { if (ch === '\r' && text[i + 1] === '\n') i++; rows.push({ values: row, line: rowLine }); row = []; line++; rowLine = line; }
    } else if (ch === '"' && !cell && !closed) quoted = true;
    else if (ch === '"' || closed) throw new Error(`Invalid CSV formatting on line ${line}.`);
    else cell += ch;
  }
  if (quoted) throw new Error(`Unclosed quoted field on line ${rowLine}.`);
  if (cell || row.length || closed) { row.push(cell); rows.push({ values: row, line: rowLine }); }
  const header = rows.shift()?.values.map(value => value.trim());
  const expected = csvTemplates[section].headers;
  if (!header || header.length !== expected.length || new Set(header).size !== expected.length || expected.some(key => !header.includes(key))) throw new Error(`CSV headers must be: ${expected.join(', ')}.`);
  const data = rows.filter(item => item.values.some(value => value.trim()));
  if (!data.length) throw new Error('The CSV file has no data rows.');
  if (data.length > 500) throw new Error('A CSV file can contain at most 500 data rows.');
  return data.map(({ values, line: rowNumber }) => {
    if (values.length !== header.length) throw new Error(`Line ${rowNumber} has ${values.length} columns; expected ${header.length}.`);
    return { line: rowNumber, values: Object.fromEntries(header.map((key, index) => [key, key === 'password' ? values[index] : values[index].trim()])) };
  });
}
