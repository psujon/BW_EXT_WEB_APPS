const express = require('express');
const router = express.Router();
const pieceRateController = require('../controllers/pieceRateController');
const authenticateToken = require('../middlewares/auth');

router.use(authenticateToken);

router.get('/', pieceRateController.getAll);
router.post('/bulk-import-from-production', pieceRateController.bulkImportFromProduction);
router.get('/increments/candidates', pieceRateController.getIncrementCandidates);
router.post('/increments/apply', pieceRateController.applyIncrement);
router.get('/increments/history', pieceRateController.getIncrementHistory);
router.delete('/increments/batches/:batchId', pieceRateController.revertIncrementBatch);
router.delete('/increments/batches/:batchId/styles/:styleId', pieceRateController.revertIncrementStyle);
router.delete('/increments/items/:itemId', pieceRateController.revertIncrementItem);
router.post('/', pieceRateController.create);
router.put('/:id', pieceRateController.update);
router.delete('/:id', pieceRateController.delete);

module.exports = router;
