const express = require('express');
const cors = require('cors');
const path = require('node:path');
require('./database/db');

const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const adminRoutes = require('./routes/adminRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const memberRoutes = require('./routes/memberRoutes');
const savingRoutes = require('./routes/savingRoutes');
const loanRoutes = require('./routes/loanRoutes');
const payrollRoutes = require('./routes/payrollRoutes');
const reportRoutes = require('./routes/reportRoutes');
const accountantRoutes = require('./routes/accountantRoutes');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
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

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/members', memberRoutes);
app.use('/api/savings', savingRoutes);
app.use('/api/transactions', savingRoutes.transactionsRouter);
app.use('/api/passbook', savingRoutes.passbookRouter);
app.use('/api/loans', loanRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/accountant', accountantRoutes);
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

app.listen(PORT, () => {
  console.log(`MAU SACCO Backend Server running on http://localhost:${PORT}`);
});