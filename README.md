# meteorological-website

Site interativo que apresenta o projeto de formatura *Previsão meteorológica local com grafos heterogêneos que fundem reanálise e estações de superfície na Região Metropolitana de São Paulo* (Escola Politécnica da USP, PCS3560, 2026).

**No ar:** https://andremorenogoveia.github.io/meteorological-website/

Autores: André Moreno, Giovani Sebastianutti e Matheus Guidoni. Orientação: Prof. Dr. Edson Satoshi Gomi; coorientação: Dr. Marcel Rodrigues de Barros.

Site estático, sem build: `index.html`, `css/`, `js/` (efeitos em WebGL2 puro) e `data/snapshot.json` (ERA5, INMET e IAG-USP em 30/09/2025; contornos do IBGE). Para rodar localmente:

```bash
python3 -m http.server 8765
```

A pasta `assets/` traz arquivos do kit [taste-skill](https://github.com/Leonxlnx/taste-skill), sob licença MIT (`assets/LICENSE`).
