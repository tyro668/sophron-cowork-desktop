// Keep raw details in the log; old runs without a recorded rule stay verbatim.
export function checkSummary(error: string | null | undefined, tr: (key: string) => string) {
  if (!error) return null;
  const count =
    /^Expect failed at node [^:]+: row count (\d+) does not satisfy rows ([<>!=]{1,2}) (\d+)$/.exec(
      error
    );
  if (count)
    return `${tr('schedule.checkRows')}: ${count[1]} · ${tr('schedule.checkRequired')} ${count[2]} ${count[3]}`;
  const rows =
    /^Expect failed at node [^:]+: (\d+) of (\d+) row\(s\) violate the assertion; (unique|check)(?: (.+))?$/.exec(
      error
    );
  if (!rows) return null;
  const reason = tr(rows[3] === 'unique' ? 'schedule.checkDuplicate' : 'schedule.checkExpression');
  return `${reason}${rows[4] ? ` ${rows[4]}` : ''} · ${rows[1]}/${rows[2]} ${tr('schedule.checkRejected')}`;
}

// Only search the displayed business explanation. Don't index raw diagnostics, paths or IDs.
export function matchesRunSearch(
  name: string,
  error: string | null | undefined,
  query: string,
  tr: (key: string) => string
) {
  return (
    !query ||
    name.toLowerCase().includes(query) ||
    !!checkSummary(error, tr)?.toLowerCase().includes(query)
  );
}
