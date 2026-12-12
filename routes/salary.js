const express = require('express');
const router = express.Router();
const salaryController = require('../controllers/salaryController');
const authenticateToken = require('../middlewares/auth');

router.use(authenticateToken);

router.get('/blocks', salaryController.getBlocks);
router.get('/section-summary', salaryController.getSectionSalarySummary);
router.get('/section-summary/pdf', salaryController.generateSectionSalarySummaryPdf);
router.get('/section-summary/excel', salaryController.exportSectionSalarySummaryExcel);
router.post('/preview', salaryController.previewSalary);
router.post('/process', salaryController.processAndSaveSalary);
router.get('/batches', salaryController.getBatches);
router.get('/batches/:id', salaryController.getBatchById);
router.put('/batches/:id', salaryController.updateBatch);
router.delete('/batches/:id', salaryController.deleteBatch);
router.get('/batches/:id/pdf', salaryController.generateBatchSalarySheetPdf);
router.get('/batches/:id/payslips', salaryController.generateBatchPayslipsPdf);
router.get('/batches/:id/excel', salaryController.exportBatchExcel);

module.exports = router;
