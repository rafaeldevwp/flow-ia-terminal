@echo off
chcp 65001 >nul
cd /d %~dp0
echo Ponte Profit -^> FlowGraph
echo 1) Deixe o Profit aberto com Arquivo -^> Exportar em Tempo Real (RTD/DDE) ativo.
echo 2) Feche outras planilhas RTD do Profit (so um programa le o RTD por vez).
echo.
python coletor.py --papeis PETR4,VALE3,UGPA3
pause
