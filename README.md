# EV Country Analytics

A browser-based EV market dashboard and optional PySpark batch pipeline.
The static website works on GitHub Pages and renders charts from a CSV selected
by the visitor, or optionally fetched from a public live CSV URL. CSV data is
parsed and analyzed in the browser; uploaded files are not sent to a server.

The dashboard updates immediately when a new CSV is selected and can poll a
configured external CSV source while the page is open. No source dataset is
included in this repository.

## Dashboard preview

The website source is in [`web/`](./web/). Open `web/index.html` in a browser,
or serve it locally:

```powershell
python -m http.server 8080 --directory web
```

Then visit [http://localhost:8080](http://localhost:8080) and upload a CSV. The
dashboard shows global EV car-stock trends, year-over-year growth, and the top
10 countries in the latest historical year, with a data-trained country stock
forecast. CSV parsing, validation, charts, ranking, model training, validation,
and prediction run client-side without a third-party JavaScript dependency.

### Automatic updates on GitHub Pages

The hosted dashboard is static and cannot see files on your computer. To enable
automatic updates, enter a public HTTPS CSV URL in the **Hosted live data**
section and select a refresh interval. The browser fetches that CSV directly,
then re-runs analytics and the forecast; the URL setting is saved in that
browser and can be stopped at any time. The CSV must use the required columns
listed below. Its server must allow cross-origin browser requests (CORS), and
the URL must not contain credentials or secrets. If CORS is not available, the
source owner must enable it or provide a public endpoint that does.

GitHub Pages does not provide a data API or keep a server running, so an online
data source is still required. Updating a repository file alone does not make
the hosted dashboard poll it; configure that file's public raw URL as the live
source. Updates run only while the dashboard page is open.

## Forecast model

The forecast panel trains a short-term supervised model from the uploaded CSV;
it does not call an external AI service or send data to a server. For each
country with at least four eligible historical EV car-stock observations, it
fits ordinary least-squares linear regression to the latest four observed
stocks against calendar year. Projections are limited to one, two, or three
years after the latest common country-stock year.

Model selection uses rolling-origin validation on up to the latest three
observations per country. It compares regression against a last-observation
("persistence") baseline using weighted absolute percentage error (WAPE):
`sum(abs(prediction - actual)) / sum(actual)`. The method with lower validation
error generates the displayed forecasts. The panel reports both errors,
validation coverage, the selected method, and forecast year. Projections are
point estimates without confidence intervals and are not guarantees; new data,
policy, supply, and market conditions may change future stock.

For the available 49,375-row local example CSV, the rolling holdout contained
117 predictions across 40 countries. The four-observation linear trend scored
13.0% WAPE versus 24.2% for persistence on that particular snapshot. This is
a historical validation result, not a promise of future accuracy; the model is
retrained and re-evaluated independently for each uploaded file.

## GitHub Pages hosting

The GitHub Actions workflow in
[`pages.yml`](./.github/workflows/pages.yml) publishes the `web/` directory
after changes to `main`.

1. Push this repository to `Mahammedjawaad6/ev-analytics-dashboard`.
2. In the repository's **Settings → Pages**, select **GitHub Actions** as the
   build and deployment source if Pages is not already enabled.
3. Check the `Deploy dashboard to GitHub Pages` workflow. Its environment
   contains the published site URL after a successful deployment.

GitHub Pages is static hosting; it can't run Spark or a streaming data feed.
GitHub also records visitor IP addresses for site security. Private-repository
Pages availability depends on the GitHub account plan. Keep the repository
private unless you choose otherwise and verify Pages is included in your plan.

## Data format

Upload a CSV with `region_country`, `category`, `parameter`, `mode`,
`powertrain`, `year`, `unit`, `value`, and `Aggregate group`. The dashboard
filters historical EV car stock, excluding projections. The displayed refresh
time indicates when the currently selected file was analyzed, not when the
underlying data provider last published new information.

## Batch analytics

The PySpark batch job reads `/data/ev-data.csv` and writes Parquet datasets
under `output/`. Keep the source CSV in the project folder locally; it is
excluded from Git and Docker build contexts.

```powershell
docker compose run --build --rm ev-analytics
```

- `global_ev_stock_growth/` — yearly global stock and year-over-year growth
- `top_countries_latest_year/` — top 10 countries in the latest historical year
- `run_summary.json` — input row count and run metadata

For local Streamlit development instead of Pages:

```powershell
$env:EV_DASHBOARD_PASSWORD = "<choose-a-strong-password>"
docker compose up --build dashboard
```

The local Docker dashboard is not the Streamlit Community Cloud deployment
environment. Its Streamlit **Deploy** control cannot discover Git metadata
inside the container because the `.git` directory is intentionally excluded
from the image. The local toolbar is therefore minimized. To deploy the
published app, open Streamlit Community Cloud and create an app from
`Mahammedjawaad6/ev-analytics-dashboard`, branch `main`, main file
`dashboard.py`. The repository must be accessible to the GitHub account
connected to Streamlit Community Cloud.

The dashboard port is published on `127.0.0.1` only. Open
[http://localhost:8501](http://localhost:8501) on the Docker host and upload the
CSV, or update the mounted `EV data by country 2026.csv` file in the project
folder. While the dashboard is open, it checks that file every 10 seconds and
recalculates the analytics and forecast from its latest contents. The file is
mounted read-only in the container; edit it on the host. An uploaded file takes
precedence until it is cleared. GitHub Pages remains static and cannot monitor a
local file; there, select the updated CSV again to refresh the analysis.

For Kubernetes, create the dashboard password Secret before deploying:

```powershell
kubectl -n pysparklearning create secret generic ev-dashboard-auth `
  --from-literal=password="<choose-a-strong-password>"
```

The Streamlit process listens on the container interface so Docker can forward
the loopback-only host port; do not broaden the host binding unless you add an
appropriate authenticated access layer.

### CI/CD deployment to Docker

GitHub Actions runs the browser tests, Python/Spark tests, builds the application
Docker image, and tests the image. After that CI workflow succeeds on `main`, a
separate workflow publishes the application image to GitHub Container Registry
(GHCR), tagged `main` and with the commit SHA. The source CSV is excluded from
the image; Compose continues to mount your local CSV read-only.

After the first successful publish, make the GHCR package public in the
repository owner's GitHub **Packages** settings if you want to pull it without
authenticating. Then deploy the published image on this Docker host from
PowerShell:

```powershell
$env:EV_ANALYTICS_IMAGE = "ghcr.io/mahammedjawaad6/ev-analytics-dashboard:main"
docker compose pull dashboard ev-analytics
docker compose up -d --no-build dashboard
```

For private packages, authenticate Docker to GHCR first with a GitHub token
that has `read:packages` permission. Compose retains the locally built image as
the default when `EV_ANALYTICS_IMAGE` is not set. This pipeline publishes an
image; it does not remotely control your PC. Pull and run the image on the
machine where you want the Docker app deployed.

### Run the PySpark notebook inside Docker

The optional `notebook` service runs JupyterLab and the notebook kernel in the
same Docker image family as the PySpark batch job. This uses the project's
pinned PySpark and Java versions instead of the host notebook's separate
environment. From the project folder, start it with:

```powershell
docker compose up --build -d notebook
docker compose logs notebook
```

Open the localhost URL and token shown in the Jupyter logs. The notebook file
is mounted into the container so edits and saved outputs persist on the host;
the CSV is mounted read-only beside it. Jupyter's published port is restricted
to `127.0.0.1`. Stop the notebook service when finished:

```powershell
docker compose stop notebook
```

## Security

- The dashboard parses uploaded CSV files in the browser and does not upload
  them. A configured live CSV is fetched directly from its public URL; never put
  credentials or private data in that URL.
- The optional local Streamlit service is unauthenticated and is therefore
  bound to host loopback only by Docker Compose.
- All CSV files, the project notebook, and generated outputs are excluded from
  Git and Docker build contexts. The Compose batch service can still bind-mount
  a local CSV at runtime without including it in the image build context.
- The CI workflow explicitly grants read-only repository-content permission.
- Regression tests check the loopback-only published port, source-data ignore
  rules, and CI permission scope:

```powershell
python -m pytest -v tests/test_compose_security.py
docker compose config --format json
```

GitHub Pages and the GitHub repository are public. Do not commit credentials or
confidential data, and do not place secrets in browser JavaScript.

## Tests

```powershell
node --test tests/dashboard_frontend.test.mjs
python -m pytest -v tests/test_compose_security.py
docker compose build
docker compose run --rm --entrypoint python ev-analytics -m pytest -v
```

GitHub Actions runs the browser analytics and PySpark tests on pushes and pull
requests to `main`.
