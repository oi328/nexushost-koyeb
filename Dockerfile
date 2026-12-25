FROM codercom/code-server:latest

# Switch to root to install packages
USER root

# Update and install dependencies, C/C++ (gcc, g++, make), Node.js, and Java 25
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    build-essential \
    nodejs \
    npm \
    git \
    && curl -fSL "https://download.oracle.com/java/25/latest/jdk-25_linux-x64_bin.deb" -o /tmp/jdk-25.deb \
    && apt-get install -y /tmp/jdk-25.deb \
    && rm -f /tmp/jdk-25.deb \
    && rm -rf /var/lib/apt/lists/*

# Set JAVA_HOME
ENV JAVA_HOME=/usr/lib/jvm/jdk-25-oracle-x64
ENV PATH="${JAVA_HOME}/bin:${PATH}"

# Install Remo AI Agent CLI tool globally
COPY remo-agent.js /usr/local/bin/remo
RUN chmod +x /usr/local/bin/remo && ln -sf /usr/local/bin/remo /usr/local/bin/remo-agent

# Switch back to the coder user
USER coder

# Install Continue extension (GitHub Copilot replacement)
RUN code-server --install-extension Continue.continue || true

# Pre-configure Continue to use Remo AI via LiteLLM
RUN mkdir -p /home/coder/.continue && \
    echo '{\n\
  "models": [\n\
    {\n\
      "title": "Remo AI (LiteLLM)",\n\
      "provider": "openai",\n\
      "model": "ollama/remo",\n\
      "apiBase": "http://host.docker.internal:4000/v1",\n\
      "apiKey": "sk-remo"\n\
    }\n\
  ],\n\
  "tabAutocompleteModel": {\n\
    "title": "Remo Autocomplete",\n\
    "provider": "openai",\n\
    "model": "ollama/remo",\n\
    "apiBase": "http://host.docker.internal:4000/v1",\n\
    "apiKey": "sk-remo"\n\
  },\n\
  "customCommands": [\n\
    {\n\
      "name": "explain",\n\
      "prompt": "اشرح لي هذا الكود بالتفصيل وبشكل مبسط",\n\
      "description": "شرح الكود المحدد"\n\
    },\n\
    {\n\
      "name": "fix",\n\
      "prompt": "ابحث عن أي أخطاء أو تحسينات في هذا الكود وقم بإصلاحها",\n\
      "description": "إصلاح وتحسين الكود"\n\
    },\n\
    {\n\
      "name": "test",\n\
      "prompt": "اكتب اختبارات شاملة (Unit tests) لهذا الكود",\n\
      "description": "كتابة اختبارات للكود"\n\
    }\n\
  ],\n\
  "allowAnonymousTelemetry": false\n\
}' > /home/coder/.continue/config.json

# Pre-configure VS Code settings for seamless experience
RUN mkdir -p /home/coder/.local/share/code-server/User && \
    echo '{\n\
  "workbench.colorTheme": "Default Dark Modern",\n\
  "editor.inlineSuggest.enabled": true,\n\
  "continue.enableTabAutocomplete": true\n\
}' > /home/coder/.local/share/code-server/User/settings.json

ENV LITELLM_URL="http://host.docker.internal:4000/v1"
ENV REMO_MODEL="ollama/remo"
