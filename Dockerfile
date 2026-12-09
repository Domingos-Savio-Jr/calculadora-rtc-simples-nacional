# API oficial da Calculadora de Tributos do Simples Nacional (Receita Federal), perfil offline.
# O banco SQLite é gerado no build com os scripts Flyway publicados pela própria Receita
# no repositório calculadora-rtc-regime-regular (ver README original, passo 3).

FROM eclipse-temurin:25-jdk AS build
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
WORKDIR /src
ARG REGIME_REGULAR_REPO=https://github.com/ReceitaFederal/calculadora-rtc-regime-regular.git
ARG REGIME_REGULAR_REF=main
RUN git clone --depth 1 --branch ${REGIME_REGULAR_REF} ${REGIME_REGULAR_REPO} /tmp/regime-regular
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN chmod +x mvnw && ./mvnw -q -B dependency:go-offline || true
COPY src src
RUN cp -r /tmp/regime-regular/flyway ./flyway \
 && mkdir -p calculadora/db \
 && ./mvnw -q -B flyway:migrate -Dflyway.configFiles=./flyway/flyway-pro.conf \
 && ./mvnw -q -B clean package -DskipTests

FROM eclipse-temurin:25-jre
WORKDIR /app
COPY --from=build /src/target/api-simples-nacional.jar ./api-simples-nacional.jar
COPY --from=build /src/calculadora ./calculadora
EXPOSE 8082 9103
ENV APP_CORS_ALLOWED_ORIGINS=http://localhost:4200,http://localhost:8080
ENTRYPOINT ["java", "-Dspring.profiles.active=offline", "-jar", "api-simples-nacional.jar"]
