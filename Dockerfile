FROM node:22.22.0

RUN apt-get update && apt-get install -y \
  curl \
  tmux \
  locales \
  && apt-get clean \
  && rm -rf /var/lib/apt/lists/* \
  && localedef -i ja_JP -c -f UTF-8 -A /usr/share/locale/locale.alias ja_JP.UTF-8

ENV LANG=ja_JP.UTF-8
ENV TZ=Asia/Tokyo

WORKDIR /app

COPY package.json ./
RUN yarn install

COPY prisma ./prisma/
COPY prisma7.config.ts ./
RUN DATABASE_URL="postgresql://dummy:dummy@localhost:5432/dummy" yarn prisma generate

COPY . .

EXPOSE 8000

CMD ["sh", "-c", "yarn prisma migrate deploy && exec yarn start"]