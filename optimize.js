const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const shrinkPdf = require('pdf-shrink'); // Swapping to the aggressive shrinker

const REPO_PATH = path.join(__dirname, 'test-repo');

async function crunchAllFiles() {
    try {
        const files = fs.readdirSync(REPO_PATH);
        
        for (const file of files) {
            const filePath = path.join(REPO_PATH, file);
            const ext = path.extname(file).toLowerCase();
            const stats = fs.statSync(filePath);
            const originalSize = (stats.size / 1024).toFixed(1);

            if (stats.isDirectory()) continue;

            // IMAGE CRUNCHER
            if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
                console.log(`[IMAGE] Found asset: ${file} (${originalSize} KB)`);
                const buffer = fs.readFileSync(filePath);
                const compressedBuffer = await sharp(buffer)
                    .resize({ width: 1200, withoutEnlargement: true })
                    .jpeg({ quality: 75, progressive: true })
                    .toBuffer();
                fs.writeFileSync(filePath, compressedBuffer);
                const newStats = fs.statSync(filePath);
                console.log(`[IMAGE] Shrunk down to: ${(newStats.size / 1024).toFixed(1)} KB`);
            } 
            
            // AGGRESSIVE PDF CRUNCHER
            else if (ext === '.pdf') {
                console.log(`[PDF] Found document: ${file} (${originalSize} KB)`);
                
                // We create a temporary output path for the shrunk PDF
                const tempOutputPath = path.join(REPO_PATH, `shrunk_${file}`);
                
                // Force compression on images/content inside the PDF
                await shrinkPdf(filePath, tempOutputPath, {
                    quality: 60 // Lowering image quality inside the PDF to save space
                });

                // Replace the original file with the shrunk one
                fs.unlinkSync(filePath); // Delete old one
                fs.renameSync(tempOutputPath, filePath); // Rename new one to original name
                
                const newStats = fs.statSync(filePath);
                console.log(`[PDF] Shrunk down to: ${(newStats.size / 1024).toFixed(1)} KB`);
            }
        }
    } catch (error) {
        console.error("❌ Error running crunch engine:", error);
    }
}

module.exports = { crunchAllFiles };