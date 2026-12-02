FROM node:22

# Python + OCR (Tesseract) + PDF export (WeasyPrint needs Pango) + fonts for non-Latin scripts
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-pip \
      tesseract-ocr tesseract-ocr-eng tesseract-ocr-hin tesseract-ocr-tel tesseract-ocr-tam \
      tesseract-ocr-spa tesseract-ocr-fra tesseract-ocr-deu \
      libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz0b libffi-dev \
      fonts-noto-core fonts-noto-ui-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY requirements.txt .
RUN pip3 install --break-system-packages -r requirements.txt

COPY . .

# Render/hosts inject PORT; locally it defaults to 5001
EXPOSE 5001

CMD ["npm", "start"]
