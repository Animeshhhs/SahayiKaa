# Stage 1: build the React website into plain HTML, CSS and JavaScript files.
FROM node:24-alpine AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: the Python server, which also serves the built website.
FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY --from=frontend /frontend/dist ./static

# Run as a normal user instead of root, which limits damage if the app is attacked.
RUN useradd --create-home sahayika
USER sahayika

# Update the tables, create the demo users, then start the server.
# Hosting services choose the port and pass it in PORT.
CMD ["sh", "-c", "alembic upgrade head && python -m app.seed && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
