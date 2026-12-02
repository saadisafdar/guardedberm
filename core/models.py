import math
from django.db import models
from django.contrib.auth.models import User


class UserProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='profile')
    full_name = models.CharField(max_length=150, blank=True)
    home_lat = models.FloatField(default=33.7833)
    home_lon = models.FloatField(default=72.7167)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.full_name or self.user.username


class HazardReport(models.Model):
    CATEGORY_CHOICES = [
        ('Flooding', 'Flooding'),
        ('Landslide', 'Landslide'),
        ('Fallen Tree', 'Fallen Tree'),
        ('Road Blockage', 'Road Blockage'),
    ]
    STATUS_CHOICES = [
        ('Unverified', 'Unverified'),
        ('Under Review', 'Under Review'),
        ('Corroborated', 'Corroborated'),
        ('Verified', 'Verified'),
    ]

    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name='reports')
    category = models.CharField(max_length=50, choices=CATEGORY_CHOICES)
    description = models.TextField()
    lat = models.FloatField()
    lon = models.FloatField()
    photo = models.ImageField(upload_to='hazards/', blank=True, null=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='Unverified')
    upvotes = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def distance_from(self, target_lat, target_lon):
        R = 6371.0
        d_lat = math.radians(self.lat - target_lat)
        d_lon = math.radians(self.lon - target_lon)
        a = (math.sin(d_lat / 2) ** 2 +
             math.cos(math.radians(target_lat)) * math.cos(math.radians(self.lat)) *
             math.sin(d_lon / 2) ** 2)
        return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))

    def __str__(self):
        return f"#{self.id} {self.category} ({self.status})"


class ReportUpvote(models.Model):
    report = models.ForeignKey(HazardReport, on_delete=models.CASCADE, related_name='vote_records')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='report_votes')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('report', 'user')

    def __str__(self):
        return f"{self.user.username} -> Report #{self.report.id}"


class Alert(models.Model):
    SEVERITY_CHOICES = [
        ('moderate', 'Moderate'),
        ('critical', 'Critical'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='alerts')
    alert_key = models.CharField(max_length=120, blank=True)
    title = models.CharField(max_length=120)
    message = models.TextField()
    severity = models.CharField(max_length=20, choices=SEVERITY_CHOICES, default='moderate')
    dismissed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.title} ({self.user.username})"