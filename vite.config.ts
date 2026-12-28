import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const rootDir = import.meta.dirname;
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          if (process.env.CAPACITOR_BUILD !== 'true') {
            const apkCandidates = [
              path.resolve(rootDir, 'پلاگین/HooshOffline.apk'),
              path.resolve(rootDir, 'app Android/HooshOffline.apk'),
            ];
            const apkSrc = apkCandidates.find(p => fs.existsSync(p));
            const apkDistDir = path.resolve(distDir, 'download');
            if (fs.existsSync(distDir) && apkSrc) {
              fs.mkdirSync(apkDistDir, {recursive: true});
              fs.copyFileSync(apkSrc, path.resolve(apkDistDir, 'HooshOffline.apk'));
            }
          }
        },
      },
      {
        name: 'serve-android-apk',
        configureServer(server) {
          server.middlewares.use('/download/HooshOffline.apk', (_req, res, next) => {
            const rootDir = import.meta.dirname;
            const apkCandidates = [
              path.resolve(rootDir, 'پلاگین/HooshOffline.apk'),
              path.resolve(rootDir, 'app Android/HooshOffline.apk'),
            ];
            const apkPath = apkCandidates.find(p => fs.existsSync(p));
            if (!apkPath) {
              return next();
            }
            const stat = fs.statSync(apkPath);
            res.setHeader('Content-Type', 'application/vnd.android.package-archive');
            res.setHeader('Content-Disposition', 'attachment; filename="HooshOffline.apk"');
            res.setHeader('Content-Length', stat.size);
            fs.createReadStream(apkPath).pipe(res);
          });
        },
      },
    ],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 30,
              },
              {
                name: 'vendor-icons',
                test: /node_modules[\\/]lucide-react[\\/]/,
                priority: 25,
              },
              {
                name: 'vendor-capacitor',
                test: /node_modules[\\/]@capacitor[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-onnx',
                test: /node_modules[\\/](onnxruntime-web|onnxruntime-common)[\\/]/,
                priority: 15,
              },
            ],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
