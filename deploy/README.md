# Deploying CliffHanger to Alibaba Cloud

Architecture: one Docker image (web + worker), Postgres, and a shared media
volume on a single ECS instance in `ap-southeast-1` (same region as the
Model Studio workspace, so video downloads stay fast).

## 0. Prereqs

- `aliyun` CLI configured (`aliyun configure`) with an AccessKey that can
  manage ECS and ACR, region `ap-southeast-1`.
- Docker locally.

## 1. Push the image to ACR

```bash
# Create a namespace + repo once in the console (Container Registry, Personal
# Edition, ap-southeast-1), then:
docker login registry-intl.ap-southeast-1.aliyuncs.com   # ACR credentials
docker build --platform linux/amd64 -t registry-intl.ap-southeast-1.aliyuncs.com/<ns>/cliffhanger:latest .
docker push registry-intl.ap-southeast-1.aliyuncs.com/<ns>/cliffhanger:latest
```

(Apple Silicon: the `--platform linux/amd64` flag matters.)

## 2. Provision ECS

Recommended: `ecs.e-c1m2.xlarge` (4 vCPU / 8 GiB — Remotion rendering is
CPU-bound) with a 100 GiB cloud disk, Ubuntu 24.04, public IP, security group
allowing 80/443 + 22.

```bash
aliyun ecs RunInstances --RegionId ap-southeast-1 \
  --ImageId ubuntu_24_04_x64_20G_alibase_*.vhd \
  --InstanceType ecs.e-c1m2.xlarge \
  --InternetMaxBandwidthOut 20 \
  --SystemDisk.Size 100 \
  --SecurityGroupId <sg> --VSwitchId <vsw> \
  --InstanceName cliffhanger
```

## 3. Boot the stack on the instance

```bash
ssh root@<ip>
apt-get update && apt-get install -y docker.io docker-compose-v2
mkdir -p /opt/cliffhanger && cd /opt/cliffhanger
# copy deploy/docker-compose.prod.yml here, plus .env.prod (from .env.prod.example)
docker login registry-intl.ap-southeast-1.aliyuncs.com
docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm migrate
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d
```

`APP_URL` in `.env.prod` must be the public URL (IP or domain) — Better Auth
derives cookie/origin trust from it.

## 4. Afterwards

- Point a domain + HTTPS at it (CDN or an SLB with a cert, or Caddy on the box).
- Watch pipeline logs: `docker compose logs -f worker`.
- Media lives in the `media` volume; back it up if episodes matter.

## Managed-services variant (later)

Swap the compose Postgres for ApsaraDB RDS PostgreSQL and the media volume
for OSS (adapter needed in `src/lib/media.ts`), then web + worker can run on
SAE/ACK and scale independently.
