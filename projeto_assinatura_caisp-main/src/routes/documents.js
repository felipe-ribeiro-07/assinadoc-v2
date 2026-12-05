const express = require('express');
const router = express.Router();

const { upload, handleUploadError } = require('../middleware/upload');
const documentController = require('../controllers/documentController');

router.post('/upload', upload.single('file'), handleUploadError, documentController.upload);
router.get('/', documentController.list);
router.get('/:docId', documentController.getById);
router.put('/:docId/fields', documentController.updateFields);
router.delete('/:docId', documentController.remove);

module.exports = router;
