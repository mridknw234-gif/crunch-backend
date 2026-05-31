const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const sharp = require('sharp'); // ⚙️ Import our new high-speed processing engine

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const DB_FILE = path.join(__dirname, 'users.json');
const UPLOAD_DIR = path.join(__dirname, 'uploads');

if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR);
}

// Store temporary raw files before compression processing
const storage = multer.diskStorage({
    destination: (req, file, cb) => { cb(null, UPLOAD_DIR); },
    filename: (req, file, cb) => { cb(null, 'raw-' + Date.now() + '-' + file.originalname); }
});
const upload = multer({ storage: storage });

function readDatabase() {
    if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify({}));
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

function writeDatabase(data) {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function getRealUploadStats() {
    let stats = { photos: 0, docs: 0, videos: 0 };
    if (!fs.existsSync(UPLOAD_DIR)) return stats;

    const files = fs.readdirSync(UPLOAD_DIR);
    for (const file of files) {
        const filePath = path.join(UPLOAD_DIR, file);
        const fileStat = fs.statSync(filePath);
        const ext = path.extname(file).toLowerCase();

        if (['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)) stats.photos += fileStat.size;
        else if (['.pdf', '.docx', '.doc', '.txt', '.xlsx'].includes(ext)) stats.docs += fileStat.size;
        else if (['.mp4', '.mkv', '.mov', '.avi'].includes(ext)) stats.videos += fileStat.size;
    }
    return stats;
}

// AUTH Endpoints
app.post('/api/auth/login', (req, res) => {
    const { provider, email, userId } = req.body;
    let db = readDatabase();
    if (!db[userId]) {
        db[userId] = { email: email, provider: provider, plan: 'Free' };
        writeDatabase(db);
    }
    res.json({ success: true, user: db[userId] });
});

app.post('/api/auth/upgrade', (req, res) => {
    const { userId, planName } = req.body;
    let db = readDatabase();
    if (!db[userId]) return res.status(404).json({ error: "User not found" });
    db[userId].plan = planName;
    writeDatabase(db);
    res.json({ success: true, plan: planName });
});

app.get('/folder-stats', (req, res) => {
    const bytes = getRealUploadStats();
    res.json({
        photosMB: (bytes.photos / (1024 * 1024)).toFixed(2),
        docsMB: (bytes.docs / (1024 * 1024)).toFixed(2),
        videosMB: (bytes.videos / (1024 * 1024)).toFixed(2)
    });
});

// 🔥 CORE PIPELINE: REAL UPLOAD & REAL CRUNCH ENGINE
app.post('/api/upload', upload.single('clientFile'), async (req, res) => {
    if (!req.file) return res.status(400).send('No file uploaded.');

    const { userId } = req.body;
    let db = readDatabase();
    const activePlan = (userId && db[userId]) ? db[userId].plan : 'Free';

    const ext = path.extname(req.file.originalname).toLowerCase();
    let targetType = 'photos';
    if (['.pdf', '.docx', '.doc', '.txt', '.xlsx'].includes(ext)) targetType = 'docs';
    else if (['.mp4', '.mkv', '.mov', '.avi'].includes(ext)) targetType = 'videos';

    const limits = {
        'Free':     { photos: 35,  docs: 30,  videos: 30 },
        'Monthly':  { photos: 100, docs: 75,  videos: 75 },
        'Yearly':   { photos: 200, docs: 150, videos: 125 },
        'Lifetime': { photos: Infinity, docs: Infinity, videos: Infinity }
    };

    const currentUploadSizeMB = req.file.size / (1024 * 1024);
    const totalDirBytes = getRealUploadStats();
    const existingCategorySizeMB = totalDirBytes[targetType] / (1024 * 1024);
    
    const projectedSizeMB = existingCategorySizeMB + currentUploadSizeMB;
    const allowedLimit = limits[activePlan][targetType];

    if (projectedSizeMB > allowedLimit) {
        fs.unlinkSync(req.file.path); // Remove temp file
        return res.status(403).json({
            error: `Limit Exceeded`,
            message: `Uploading this file pushes your ${targetType} tier to ${projectedSizeMB.toFixed(2)}MB. Your current limit is ${allowedLimit}MB.`
        });
    }

    // ⚡ REAL IMAGE COMPRESSION LOGIC Execution
    if (targetType === 'photos' && ['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
        const outputFilename = 'crunched-' + Date.now() + '.webp';
        const outputPath = path.join(UPLOAD_DIR, outputFilename);

        try {
            console.log(`⚡ [ENGINE] Compressing incoming asset: ${req.file.originalname}`);
            
            // Core processing: Resizes wide images down, converts to WebP, and reduces quality factor to 75%
            await sharp(req.file.path)
                .resize({ width: 1920, withoutEnlargement: true }) // Caps heavy resolutions to standard HD max
                .webp({ quality: 75 }) // Highly efficient compression algorithm
                .toFile(outputPath);

            const initialBytes = req.file.size;
            const finalBytes = fs.statSync(outputPath).size;
            const savingsPercent = (((initialBytes - finalBytes) / initialBytes) * 100).toFixed(1);

            // Clean up the heavy raw file off the drive since we have the crunched version
            fs.unlinkSync(req.file.path);

            console.log(`✅ [ENGINE] Success! Saved ${savingsPercent}% disk space.`);
            return res.status(200).send(`Crunched asset by ${savingsPercent}% successfully!`);

        } catch (compressError) {
            console.error("⛔ Compression fail:", compressError);
            return res.status(500).send("Optimization engine failed on pixel arrays.");
        }
    }

    // If it's a doc or video, we pass it through normally for now
    const permanentPath = path.join(UPLOAD_DIR, req.file.filename.replace('raw-', ''));
    fs.renameSync(req.file.path, permanentPath);
    
    console.log(`📥 [STORAGE] Retained standard file: ${req.file.originalname}`);
    res.status(200).send(`Successfully stored file: ${req.file.originalname}!`);
});

app.listen(PORT, () => {
    console.log(`\n📡 Compression Engine Active on: http://localhost:${PORT}\n`);
});