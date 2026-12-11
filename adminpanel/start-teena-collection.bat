@echo off
cd /d "%~dp0.."
echo Starting Teena Collection at http://localhost:3000 ...
start "" http://localhost:3000
npm run dev
