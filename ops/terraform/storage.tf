resource "aws_s3_bucket" "media" {
    bucket = "photoshare-prod-media-709865789463-use1"
    tags = {
        project = "homeroll"
    }

    lifecycle {
        prevent_destroy = true
    }

}