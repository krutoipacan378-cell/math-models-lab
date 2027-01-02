@echo off
rem Обучение Ergodic-1 одной командой: окружение, данные, обучение, проверка на test, экспорт на сайт.
cd /d "%~dp0\.."
if not exist research\.venv python -m venv research\.venv
research\.venv\Scripts\python -m pip install -q --disable-pip-version-check numpy onnx onnxscript onnxruntime yfinance
research\.venv\Scripts\python -c "import torch" 2>nul || research\.venv\Scripts\python -m pip install torch==2.9.1 --index-url https://download.pytorch.org/whl/cu128
research\.venv\Scripts\python research\download.py || exit /b 1
research\.venv\Scripts\python research\ergodic1.py train test export || exit /b 1
node scripts\backtest.ts
