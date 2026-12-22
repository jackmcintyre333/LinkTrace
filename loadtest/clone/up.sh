#!/usr/bin/env bash
# Provision the replica cluster every load and chaos test runs against: a
# throwaway copy of prod on one t4g.small like the prod node, in the
# prod VPC subnet and security group (egress only, no inbound ports), serving
# https://demo.linktrace.org through the demo Cloudflare tunnel.
#
# Run with your short-lived AccountFullAccessRole credentials. Prints the
# instance id; reach it with `aws ssm start-session --target <id>`.
#
# Env:
#   TTL_MINUTES  self-terminate after this long (default 240)
#   CPU_CREDITS  unlimited (default): prod with a full credit balance; small
#                surplus charge (at most ~$0.07/h at 100% CPU).
#                standard: starts with no credits, i.e. prod after its
#                credits have run out (throttled to 20% of each vCPU).
#   BALLAST_MB   RAM the prod node uses outside the app (default 600;
#                measure it, README step 1)
#   BRANCH       LinkTrace branch with loadtest/ (default chaos-and-load)
#
# Costs about $0.02/h plus credit surplus. Stop it with down.sh.
set -euo pipefail

export AWS_REGION=${AWS_REGION:-us-east-2}
name=linktrace
clone=$name-loadtest-clone
demo_param=/$name/prod/cloudflare/demo_tunnel_token
here=$(cd "$(dirname "$0")" && pwd)

if [[ -n $(aws ec2 describe-instances --filters "Name=tag:Name,Values=$clone" \
  "Name=instance-state-name,Values=pending,running" --query 'Reservations[].Instances[].InstanceId' --output text) ]]; then
  echo "A clone is already running; use it or run down.sh first." >&2
  exit 1
fi

subnet=$(aws ec2 describe-subnets --filters "Name=tag:Name,Values=$name-public-*" --query 'Subnets[0].SubnetId' --output text)
sg=$(aws ec2 describe-security-groups --filters "Name=group-name,Values=$name-node" --query 'SecurityGroups[0].GroupId' --output text)
ami=$(aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64 --query Parameter.Value --output text)
account=$(aws sts get-caller-identity --query Account --output text)

# Instance role: Session Manager, plus reading the demo tunnel token. Nothing
# else: the clone never sees prod secrets or the backup bucket.
if ! aws iam get-role --role-name "$clone" >/dev/null 2>&1; then
  aws iam create-role --role-name "$clone" --description "LinkTrace load-test clone (loadtest/clone)" \
    --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ec2.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
  aws iam attach-role-policy --role-name "$clone" --policy-arn arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore
  aws iam put-role-policy --role-name "$clone" --policy-name demo-tunnel-token --policy-document \
    "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"ssm:GetParameter\",\"Resource\":\"arn:aws:ssm:$AWS_REGION:$account:parameter$demo_param\"}]}"
  aws iam create-instance-profile --instance-profile-name "$clone" >/dev/null
  aws iam add-role-to-instance-profile --instance-profile-name "$clone" --role-name "$clone"
  echo "Created IAM role $clone; waiting for it to propagate..."
  sleep 15
fi

# k3s version: whatever prod's Ansible pins.
k3s_version=$(curl -sfL https://raw.githubusercontent.com/jackmcintyre333/linktrace-infra/main/ansible/roles/k3s/defaults/main.yml \
  | sed -n 's/^k3s_version: *//p')

user_data=$(sed \
  -e "s|__TTL_MINUTES__|${TTL_MINUTES:-240}|" \
  -e "s|__K3S_VERSION__|$k3s_version|" \
  -e "s|__REGION__|$AWS_REGION|" \
  -e "s|__DEMO_TOKEN_PARAM__|$demo_param|" \
  -e "s|__BRANCH__|${BRANCH:-chaos-and-load}|" \
  -e "s|__BALLAST_MB__|${BALLAST_MB:-600}|" \
  "$here/user-data.sh")

id=$(aws ec2 run-instances \
  --image-id "$ami" --instance-type t4g.small \
  --subnet-id "$subnet" --security-group-ids "$sg" --associate-public-ip-address \
  --iam-instance-profile "Name=$clone" \
  --credit-specification "CpuCredits=${CPU_CREDITS:-unlimited}" \
  --metadata-options HttpTokens=required,HttpPutResponseHopLimit=2,HttpEndpoint=enabled \
  --block-device-mappings 'DeviceName=/dev/xvda,Ebs={VolumeSize=16,VolumeType=gp3,Encrypted=true,DeleteOnTermination=true}' \
  --instance-initiated-shutdown-behavior terminate \
  --user-data "$user_data" \
  --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=$clone}]" "ResourceType=volume,Tags=[{Key=Name,Value=$clone}]" \
  --query 'Instances[0].InstanceId' --output text)

cat <<EOF
Clone $id starting (self-terminates after ${TTL_MINUTES:-240} min). It is ready in ~5 min, when
  aws ssm start-session --target $id
  sudo tail -f /var/log/cloud-init-output.log      # ends with CLONE READY
and https://demo.linktrace.org serves the app.
Do not run app-repo CI previews meanwhile: they share the demo tunnel and
Cloudflare would split traffic between the two.
EOF
