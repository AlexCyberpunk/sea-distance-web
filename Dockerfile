# Use an official Python runtime as a lightweight parent image
FROM python:3.11-slim

# Set the working directory in the container
WORKDIR /app

# Copy the requirements file into the container
COPY backend/requirements.txt ./backend/

# Install dependencies
RUN pip install --no-cache-dir -r backend/requirements.txt

# Copy the backend and frontend directories into the container
COPY backend/ ./backend/
COPY frontend/ ./frontend/

# Set the working directory to backend where main.py runs
WORKDIR /app/backend

# Expose port 8000 for FastAPI
EXPOSE 8000

# Command to run the application using Uvicorn
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
