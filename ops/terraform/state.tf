resource "aws_s3_bucket" "terraform_state" {
  bucket = "homeroll-terraform-state-709865789463-use1"

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_versioning" "terraform_state" {
  bucket = aws_s3_bucket.terraform_state.id

  versioning_configuration {
    status = "Enabled"
  }
}