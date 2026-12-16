function addMonths(dateStr, monthsToAdd) {
  const d = new Date(dateStr);
  d.setMonth(d.getMonth() + monthsToAdd);
  return d.toISOString().slice(0, 10);
}

function calculateDailyInterest(amount, annualRate, days) {
  return Number(((Number(amount) * (Number(annualRate) / 100) * Number(days)) / 360).toFixed(2));
}

function daysBetween(startDate, endDate) {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  return Math.max(0, Math.round((end - start) / 86400000));
}

function getCompletedMembershipMonths(joinedAt, currentDate = new Date()) {
  const joinedDate = new Date(joinedAt);
  const today = new Date(currentDate);
  if (Number.isNaN(joinedDate.getTime()) || Number.isNaN(today.getTime())) return null;

  const anniversaryDay = Math.min(
    joinedDate.getUTCDate(),
    new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).getUTCDate()
  );
  return (
    (today.getUTCFullYear() - joinedDate.getUTCFullYear()) * 12 +
    today.getUTCMonth() - joinedDate.getUTCMonth() -
    (today.getUTCDate() < anniversaryDay ? 1 : 0)
  );
}

function calculateMaxEligibleLoanAmount(ownCapital, loanMultiplier, maxLoanCap) {
  const capital = Number(ownCapital);
  const multiplier = Number(loanMultiplier);
  const cap = Number(maxLoanCap);
  if (
    !Number.isFinite(capital) || capital < 0 ||
    !Number.isFinite(multiplier) || multiplier <= 0 ||
    !Number.isFinite(cap) || cap <= 0
  ) {
    return 0;
  }
  return Number(Math.min(capital * multiplier, cap).toFixed(2));
}

function getLoanSalaryInstallmentLimit(monthlySalary, salaryLimitPercent) {
  const salary = Number(monthlySalary);
  const percent = Number(salaryLimitPercent);
  if (
    !Number.isFinite(salary) || salary < 0 ||
    !Number.isFinite(percent) || percent < 0 || percent > 100
  ) {
    return 0;
  }
  return Number((salary * percent / 100).toFixed(2));
}

function isLoanInstallmentWithinSalaryLimit(monthlyInstallment, monthlySalary, salaryLimitPercent) {
  const installment = Number(monthlyInstallment);
  return Number.isFinite(installment) && installment >= 0 &&
    installment <= getLoanSalaryInstallmentLimit(monthlySalary, salaryLimitPercent);
}

function generateLoanSchedule({
  principal,
  loanType,
  annualInterestRate,
  serviceChargeRate,
  termMonths,
  startDate = new Date().toISOString().slice(0, 10),
}) {
  if (
    !Number.isFinite(Number(principal)) ||
    Number(principal) <= 0 ||
    !Number.isFinite(Number(annualInterestRate)) ||
    !Number.isFinite(Number(serviceChargeRate)) ||
    !Number.isSafeInteger(Number(termMonths)) ||
    Number(termMonths) <= 0
  ) {
    throw new Error('A valid principal, current rate settings, and loan term are required.');
  }

  const rows = [];
  let balance = Number(principal);
  let cumulativeInterest = 0;
  const paymentCount = Number(termMonths);
  const annualRate = Number(annualInterestRate);
  const serviceRate = Number(serviceChargeRate);

  if (loanType === 'interest_free_service_10') {
    const totalServiceCharge = Number(((principal * serviceRate) / 100).toFixed(2));
    const monthlyPrincipal = Number((principal / paymentCount).toFixed(2));
    const monthlyCharge = Number((totalServiceCharge / paymentCount).toFixed(2));
    const monthlyPayment = Number((monthlyPrincipal + monthlyCharge).toFixed(2));

    for (let i = 1; i <= paymentCount; i++) {
      const pmtPrincipal = i === paymentCount ? Number(balance.toFixed(2)) : monthlyPrincipal;
      const ending = Number(Math.max(0, balance - pmtPrincipal).toFixed(2));
      cumulativeInterest = Number((cumulativeInterest + monthlyCharge).toFixed(2));

      rows.push({
        installment_no: i,
        due_date: addMonths(startDate, i),
        beginning_balance: Number(balance.toFixed(2)),
        principal_amount: pmtPrincipal,
        interest_amount: monthlyCharge,
        total_payment: Number((pmtPrincipal + monthlyCharge).toFixed(2)),
        ending_balance: ending,
        cumulative_interest: cumulativeInterest,
      });
      balance = ending;
    }

    return {
      monthlyInstallment: monthlyPayment,
      totalPayable: Number((principal + totalServiceCharge).toFixed(2)),
      schedule: rows,
    };
  }

  const monthlyRate = annualRate / 100 / 12;
  const factor = Math.pow(1 + monthlyRate, paymentCount);
  const rawPmt = monthlyRate === 0
    ? Number(principal) / paymentCount
    : (principal * monthlyRate * factor) / (factor - 1);
  const monthlyPayment = Math.round(rawPmt);

  let totalPayable = 0;
  let previousDueDate = startDate;
  for (let i = 1; i <= paymentCount; i++) {
    const dueDate = addMonths(startDate, i);
    const days = daysBetween(previousDueDate, dueDate);
    const interest = calculateDailyInterest(balance, annualRate, days);
    let principalPart = Number((monthlyPayment - interest).toFixed(2));
    if (i === paymentCount || principalPart > balance) {
      principalPart = Number(balance.toFixed(2));
    }
    const totalPmt = Number((principalPart + interest).toFixed(2));
    const ending = Number(Math.max(0, balance - principalPart).toFixed(2));
    cumulativeInterest = Number((cumulativeInterest + interest).toFixed(2));
    totalPayable += totalPmt;

    rows.push({
      installment_no: i,
      due_date: dueDate,
      beginning_balance: Number(balance.toFixed(2)),
      principal_amount: principalPart,
      interest_amount: interest,
      total_payment: totalPmt,
      ending_balance: ending,
      cumulative_interest: cumulativeInterest,
    });
    balance = ending;
    previousDueDate = dueDate;
  }

  return {
    monthlyInstallment: monthlyPayment,
    totalPayable: Number(totalPayable.toFixed(2)),
    schedule: rows,
  };
}

module.exports = {
  calculateMaxEligibleLoanAmount,
  calculateDailyInterest,
  getCompletedMembershipMonths,
  generateLoanSchedule,
  getLoanSalaryInstallmentLimit,
  isLoanInstallmentWithinSalaryLimit,
};