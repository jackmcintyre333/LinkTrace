#!/usr/bin/env bash
# Terminate the prod clone (its root volume goes with it). The IAM role is
# kept for next time; pass --purge to delete it too.
set -euo pipefail
export AWS_REGION=${AWS_REGION:-us-east-2}
clone=linktrace-loadtest-clone

ids=$(aws ec2 describe-instances --filters "Name=tag:Name,Values=$clone" \
  "Name=instance-state-name,Values=pending,running,stopping,stopped" \
  --query 'Reservations[].Instances[].InstanceId' --output text)
if [[ -n $ids ]]; then
  # shellcheck disable=SC2086
  aws ec2 terminate-instances --instance-ids $ids --query 'TerminatingInstances[].InstanceId' --output text
  # shellcheck disable=SC2086
  aws ec2 wait instance-terminated --instance-ids $ids
  echo "terminated: $ids"
else
  echo "no clone running"
fi

if [[ ${1:-} == --purge ]] && aws iam get-role --role-name "$clone" >/dev/null 2>&1; then
  aws iam remove-role-from-instance-profile --instance-profile-name "$clone" --role-name "$clone"
  aws iam delete-instance-profile --instance-profile-name "$clone"
  aws iam delete-role-policy --role-name "$clone" --policy-name demo-tunnel-token
  aws iam detach-role-policy --role-name "$clone" --policy-arn arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore
  aws iam delete-role --role-name "$clone"
  echo "deleted IAM role $clone"
fi
