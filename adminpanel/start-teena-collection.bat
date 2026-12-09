@echo off
cd /d "%~dp0teena-collection"
echo Starting Teena Collection at http://localhost:3000 ...
start "" http://localhost:3000
npm run dev
