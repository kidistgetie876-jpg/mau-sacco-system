const MAX_MEMBER_WARNINGS = 3;

function getMemberWarningTransition(memberWarningCount, historyWarningCount) {
  const normalizeCount = (value) => {
    const count = Number(value);
    return Number.isSafeInteger(count) && count > 0 ? count : 0;
  };
  const currentWarningCount = Math.max(
    normalizeCount(memberWarningCount),
    normalizeCount(historyWarningCount)
  );
  if (currentWarningCount >= MAX_MEMBER_WARNINGS) return null;

  const warningNumber = currentWarningCount + 1;
  return {
    warningNumber,
    status: warningNumber === MAX_MEMBER_WARNINGS ? 'dismissed' : 'active',
  };
}

module.exports = {
  MAX_MEMBER_WARNINGS,
  getMemberWarningTransition,
};
