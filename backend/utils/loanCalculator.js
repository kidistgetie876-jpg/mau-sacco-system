function addMonths(dateStr, monthsToAdd) {
  const d = new Date(dateStr);
  d.setMonth(d.getMonth() + monthsToAdd);
  return d.toISOString().slice(0, 10);
}

function generateLoanSchedule({
  principal,
  loanType,
  annualInterestRate = 15,
  serviceChargeRate = 10,
  termMonths = 36,
  startDate = new Date().toISOString().slice(0, 10),
}) {
  const rows = [];
  let balance = Number(principal);
  let cumulativeInterest = 0;

  if (loanType === 'interest_free_service_10') {
    const totalServiceCharge = Number(((principal * serviceChargeRate) / 100).toFixed(2));
    const monthlyPrincipal = Number((principal / termMonths).toFixed(2));
    const monthlyCharge = Number((totalServiceCharge / termMonths).toFixed(2));
    const monthlyPayment = Number((monthlyPrincipal + monthlyCharge).toFixed(2));

    for (let i = 1; i <= termMonths; i++) {
      const pmtPrincipal = i === termMonths ? Number(balance.toFixed(2)) : monthlyPrincipal;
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

  // Standard 15% Declining Balance PMT Amortization (Matches MAU Excel)
  const monthlyRate = annualInterestRate / 100 / 12;
  const factor = Math.pow(1 + monthlyRate, termMonths);
  const rawPmt = (principal * monthlyRate * factor) / (factor - 1);
  const monthlyPayment = Math.round(rawPmt); // Matches MAU 10,000/36m => 347 ETB & 156k => 5,408 ETB

  let totalPayable = 0;
  for (let i = 1; i <= termMonths; i++) {
    const interest = Number((balance * monthlyRate).toFixed(2));
    let principalPart = Number((monthlyPayment - interest).toFixed(2));
    if (i === termMonths || principalPart > balance) {
      principalPart = Number(balance.toFixed(2));
    }
    const totalPmt = Number((principalPart + interest).toFixed(2));
    const ending = Number(Math.max(0, balance - principalPart).toFixed(2));
    cumulativeInterest = Number((cumulativeInterest + interest).toFixed(2));
    totalPayable += totalPmt;

    rows.push({
      installment_no: i,
      due_date: addMonths(startDate, i),
      beginning_balance: Number(balance.toFixed(2)),
      principal_amount: principalPart,
      interest_amount: interest,
      total_payment: totalPmt,
      ending_balance: ending,
      cumulative_interest: cumulativeInterest,
    });
    balance = ending;
  }

  return {
    monthlyInstallment: monthlyPayment,
    totalPayable: Number(totalPayable.toFixed(2)),
    schedule: rows,
  };
}

module.exports = { generateLoanSchedule };