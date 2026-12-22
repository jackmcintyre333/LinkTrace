#!/bin/bash
# Boot script for the prod clone (rendered by up.sh: the __VARS__ are filled in).
# Mirrors the prod node where it affects capacity: same k3s version and
# disabled add-ons, 2 GB swapfile with swappiness 10. Skips what doesn't
# (SELinux enforcing, secrets encryption, CloudWatch agent, ansible-pull).
# Progress: /var/log/cloud-init-output.log
set -euxo pipefail

# Safety net: power off (= terminate, see up.sh) after the TTL, so a
# forgotten clone can't eat the $20 budget.
shutdown -h +__TTL_MINUTES__

fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
sysctl -w vm.swappiness=10 vm.overcommit_memory=1

dnf install -y git
mkdir -p /etc/rancher/k3s
cat >/etc/rancher/k3s/config.yaml <<'EOF'
write-kubeconfig-mode: "0600"
disable: [traefik, servicelb]
kubelet-arg: [fail-swap-on=false]
EOF
curl -sfL https://get.k3s.io | INSTALL_K3S_VERSION='__K3S_VERSION__' sh -
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
until kubectl get nodes 2>/dev/null | grep -q ' Ready'; do sleep 5; done

# Same Secret names and keys the prod ExternalSecrets produce; throwaway values.
rand() { head -c 24 /dev/urandom | base64 | tr -d '/+='; }
pg=$(rand)
token=$(aws ssm get-parameter --region __REGION__ --with-decryption \
  --name __DEMO_TOKEN_PARAM__ --query Parameter.Value --output text)
kubectl create namespace linktrace
kubectl -n linktrace create secret generic postgres-credentials \
  --from-literal=POSTGRES_USER=linktrace --from-literal=POSTGRES_DB=linktrace --from-literal=POSTGRES_PASSWORD="$pg"
kubectl -n linktrace create secret generic api-secrets \
  --from-literal=DATABASE_URL="postgresql+psycopg://linktrace:$pg@postgres:5432/linktrace" \
  --from-literal=SECRET_KEY="$(rand)$(rand)" --from-literal=REDIS_URL=redis://redis:6379/0
kubectl -n linktrace create secret generic cloudflared-token --from-literal=TUNNEL_TOKEN="$token"

git clone --depth 1 -b '__BRANCH__' https://github.com/jackmcintyre333/LinkTrace /opt/linktrace
cd /opt/linktrace/loadtest/clone/overlay
sed -i 's/BALLAST_MB_VALUE/__BALLAST_MB__/' ballast.yaml
kubectl apply -k .
kubectl -n linktrace wait --for=condition=complete job/migrate --timeout=600s
kubectl -n linktrace rollout status deploy/api --timeout=600s
kubectl -n linktrace rollout status deploy/frontend --timeout=600s

# Test accounts for k6 (password: see the command seed/job.sh prints).
bash /opt/linktrace/loadtest/seed/job.sh seed
echo "CLONE READY"
