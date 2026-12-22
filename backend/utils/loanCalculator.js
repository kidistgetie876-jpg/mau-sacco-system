function addMonths(dateStr, monthsToAdd) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const targetMonthIndex = month - 1 + monthsToAdd;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDayOfMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDayOfMonth)))
    .toISOString()
    .slice(0, 10);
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
  const days = 30;
  let totalPayable = 0;
  let maxMonthlyInstallment = 0;

  if (loanType === 'interest_free_service_10') {
    const totalServiceCharge = Number(((principal * serviceRate) / 100).toFixed(2));
    const principalCents = Math.round(Number(principal) * 100);
    const serviceChargeCents = Math.round(totalServiceCharge * 100);
    const monthlyPrincipal = Math.floor(principalCents / paymentCount) / 100;
    const monthlyCharge = Math.floor(serviceChargeCents / paymentCount) / 100;
    for (let i = 1; i <= paymentCount; i++) {
      const dueDate = addMonths(startDate, i);
      const pmtPrincipal = i === paymentCount
        ? Number(balance.toFixed(2))
        : Number(Math.min(balance, monthlyPrincipal).toFixed(2));
      const charge = i === paymentCount
        ? Number(((serviceChargeCents - Math.round(cumulativeInterest * 100)) / 100).toFixed(2))
        : monthlyCharge;
      const ending = Number(Math.max(0, balance - pmtPrincipal).toFixed(2));
      cumulativeInterest = Number((cumulativeInterest + charge).toFixed(2));
      const totalPayment = Number((pmtPrincipal + charge).toFixed(2));

      rows.push({
        installment_no: i,
        due_date: dueDate,
        days,
        beginning_balance: Number(balance.toFixed(2)),
        principal_amount: pmtPrincipal,
        interest_amount: charge,
        total_payment: totalPayment,
        ending_balance: ending,
        cumulative_interest: cumulativeInterest,
      });
      balance = ending;
      totalPayable += totalPayment;
      maxMonthlyInstallment = Math.max(maxMonthlyInstallment, totalPayment);
    }

    const totalPayableCents = Math.round(totalPayable * 100);
    return {
      monthlyInstallment: Math.round(totalPayableCents / paymentCount) / 100,
      maxMonthlyInstallment,
      totalPayable: Number(totalPayable.toFixed(2)),
      schedule: rows,
    };
  }

  const principalCents = Math.round(Number(principal) * 100);
  const monthlyPrincipalCents = Math.floor(principalCents / paymentCount);
  for (let i = 1; i <= paymentCount; i++) {
    const dueDate = addMonths(startDate, i);
    const interest = Number((
      balance * (annualRate / 100) * days / 360
    ).toFixed(2));
    let principalPart = monthlyPrincipalCents / 100;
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
      days,
      beginning_balance: Number(balance.toFixed(2)),
      principal_amount: principalPart,
      interest_amount: interest,
      total_payment: totalPmt,
      ending_balance: ending,
      cumulative_interest: cumulativeInterest,
    });
    balance = ending;
    maxMonthlyInstallment = Math.max(maxMonthlyInstallment, totalPmt);
  }

  const totalPayableCents = Math.round(totalPayable * 100);
  return {
    monthlyInstallment: Math.round(totalPayableCents / paymentCount) / 100,
    maxMonthlyInstallment,
    totalPayable: Number(totalPayable.toFixed(2)),
    schedule: rows,
  };
}

function calculateRemainingPrincipal(principalAmount, confirmedRepayments) {
  const principal = Number(principalAmount);
  if (!Number.isFinite(principal) || principal < 0 || !Array.isArray(confirmedRepayments)) {
    throw new Error('A valid principal and confirmed repayment list are required.');
  }
  const principalCents = Math.round(principal * 100);
  const paidCents = confirmedRepayments.reduce((total, repayment) => {
    const repaymentPrincipal = Number(repayment.principal_amount);
    if (!Number.isFinite(repaymentPrincipal) || repaymentPrincipal < 0) {
      throw new Error('Confirmed repayment principal must be a non-negative amount.');
    }
    return total + Math.round(repaymentPrincipal * 100);
  }, 0);
  return Number((Math.max(0, principalCents - paidCents) / 100).toFixed(2));
}

module.exports = {
  calculateMaxEligibleLoanAmount,
  calculateRemainingPrincipal,
  getCompletedMembershipMonths,
  generateLoanSchedule,
  getLoanSalaryInstallmentLimit,
  isLoanInstallmentWithinSalaryLimit,
};