export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
): void {
  const escapeCell = (val: string | number | boolean | null | undefined): string => {
    let str = val === null || val === undefined ? '' : String(val);
    // Neutralize Excel formula injection (=, +, -, @) while keeping plain numbers intact
    if (
      typeof val === 'string' &&
      /^[=+\-@\t\r]/.test(str) &&
      !/^-?\d+(\.\d+)?$/.test(str.trim())
    ) {
      str = `'${str}`;
    }
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ];

  // UTF-8 BOM ensures Marathi/Hindi/Unicode characters open properly in Excel
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
