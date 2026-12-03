from django.contrib import admin
from .models import Alert, HazardReport, ReportUpvote, UserProfile


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ('user', 'full_name', 'home_lat', 'home_lon', 'geofence_radius', 'travel_mode', 'updated_at')
    search_fields = ('full_name', 'user__username', 'user__email')


@admin.register(HazardReport)
class HazardReportAdmin(admin.ModelAdmin):
    list_display = ('id', 'category', 'severity', 'status', 'upvotes', 'owner', 'location_name', 'created_at')
    list_filter = ('status', 'severity', 'category', 'created_at')
    list_editable = ('status',)
    search_fields = ('description', 'location_name', 'owner__username', 'owner__email')
    actions = ['mark_verified', 'mark_unverified']

    @admin.action(description='Mark selected reports as Verified')
    def mark_verified(self, request, queryset):
        queryset.update(status='Verified')

    @admin.action(description='Mark selected reports as Unverified')
    def mark_unverified(self, request, queryset):
        queryset.update(status='Unverified')


@admin.register(ReportUpvote)
class ReportUpvoteAdmin(admin.ModelAdmin):
    list_display = ('report', 'user', 'created_at')
    search_fields = ('user__username', 'report__description')


@admin.register(Alert)
class AlertAdmin(admin.ModelAdmin):
    list_display = ('title', 'category', 'severity', 'user', 'dismissed', 'created_at')
    list_filter = ('severity', 'category', 'dismissed', 'created_at')
    search_fields = ('title', 'message', 'user__username')