# Stage 1: build the React website into plain HTML, CSS and JavaScript files.
FROM node:24-alpine AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# The website uses the same checking form as the extension.
COPY extension/src /extension/src
RUN npm run build

# Stage 2: build the practice U-WIN site in the same way.
FROM node:24-alpine AS mock-uwin
WORKDIR /mock-uwin
COPY mock-uwin/package.json mock-uwin/package-lock.json ./
RUN npm ci
COPY mock-uwin/ ./
RUN npm test && npm run build

# Stage 3: the Python server, which also serves both built sites.
FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY --from=frontend /frontend/dist ./static
COPY --from=mock-uwin /mock-uwin/dist ./static/mock-uwin

# Run as a normal user instead of root, which limits damage if the app is attacked.
RUN useradd --create-home sahayika
USER sahayika

# Update the tables, create the demo users, then start the server.
# Hosting services choose the port and pass it in PORT.
CMD ["sh", "-c", "alembic upgrade head && python -m app.seed && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
