# Build context: repository root. The Supabase URL, its public (anon) key and the address of the API are compiled in, so pass them as build args.
FROM node:24-alpine AS build
ARG SUPABASE_URL
ARG SUPABASE_ANON_KEY
ARG API_URL
ENV SUPABASE_URL=$SUPABASE_URL SUPABASE_ANON_KEY=$SUPABASE_ANON_KEY API_URL=$API_URL
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build:deploy --filter=@fnara/dashboard

FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/dashboard/dist/dashboard/browser /usr/share/nginx/html
EXPOSE 80
