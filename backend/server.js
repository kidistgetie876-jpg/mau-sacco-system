function reportFatalError(context, error) {
  const details = error instanceof Error
    ? error.stack || error.message
    : String(error);
  process.stderr.write(`[backend] ${context}\n${details}\n`, () => process.exit(1));
}

process.on('uncaughtException', (error) => {
  reportFatalError('Uncaught exception; terminating backend.', error);
});
process.on('unhandledRejection', (reason) => {
  reportFatalError('Unhandled promise rejection; terminating backend.', reason);
});

const express = require('express');
const cors = require('cors');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const PORT = Number(process.env.PORT || 5000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('PORT must be a valid TCP port between 1 and 65535.');
}

const { requestContextMiddleware } = require('./utils/systemLogger');
require('./database/db');
const { systemLockdownMiddleware } = require('./middleware/systemLockdown');

const authRoutes = require('./routes/authRoutes');
const systemRoutes = require('./routes/systemRoutes');
const userRoutes = require('./routes/userRoutes');
const adminRoutes = require('./routes/adminRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const memberRoutes = require('./routes/memberRoutes');
const savingRoutes = require('./routes/savingRoutes');
const loanRoutes = require('./routes/loanRoutes');
const payrollRoutes = require('./routes/payrollRoutes');
const reportRoutes = require('./routes/reportRoutes');
const accountantRoutes = require('./routes/accountantRoutes');
const storedSlipRoutes = require('./routes/storedSlipRoutes');
const staffRoutes = require('./routes/staffRoutes');
const siteContentRoutes = require('./routes/siteContentRoutes');
const contactRoutes = require('./routes/contactRoutes');

const app = express();

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(requestContextMiddleware);
app.use(
  '/uploads/profile-photos',
  express.static(path.join(__dirname, 'uploads', 'profile-photos'), {
    dotfiles: 'deny',
    immutable: true,
    maxAge: '1y',
  })
);

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    system: 'MAU Staff Saving and Credit Management System API',
    timestamp: new Date().toISOString(),
  });
});

app.use(systemLockdownMiddleware);
app.use('/api/system', systemRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/policy-settings', settingsRoutes);
app.use('/api/members', memberRoutes);
app.use('/api/savings', savingRoutes);
app.use('/api/bank-slips', savingRoutes.bankSlipDeletionRouter);
app.use('/api/transactions', savingRoutes.transactionsRouter);
app.use('/api/passbook', savingRoutes.passbookRouter);
app.use('/api/loans', loanRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/accountant', accountantRoutes);
app.use('/api/stored-slips', storedSlipRoutes);
app.use('/api', siteContentRoutes);
app.use('/api', contactRoutes);
app.use('/api', reportRoutes);

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);

  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600
    ? error.status
    : 500;
  const message = error.type === 'entity.too.large'
    ? 'Request payload exceeds the 50 MB limit.'
    : error.message || 'An unexpected error occurred while processing the request.';

  res.status(status).json({ error: message });
});

const server = app.listen(PORT, () => {
  console.log(`MAU SACCO Backend Server running on http://localhost:${PORT}`);
});
server.on('error', (error) => {
  reportFatalError(`Failed to listen on port ${PORT}.`, error);
});