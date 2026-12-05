// Default API configuration for local static serving.
// In Docker (Nginx), this file is overridden at container startup to use relative same-origin proxy paths ('').
window.__API_BASE__ = window.__API_BASE__ !== undefined ? window.__API_BASE__ : 'http://localhost:3001';
