from django.contrib import admin
from .models import Alert, HazardReport, ReportUpvote, UserProfile


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ('user', 'full_name', 'home_lat', 'home_lon', 'updated_at')
    search_fields = ('full_name', 'user__username', 'user__email')


@admin.register(HazardReport)
class HazardReportAdmin(admin.ModelAdmin):
    list_display = ('id', 'category', 'status', 'upvotes', 'owner', 'lat', 'lon', 'created_at')
    list_filter = ('status', 'category', 'created_at')
    list_editable = ('status',)
    search_fields = ('description', 'owner__username', 'owner__email')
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
    list_display = ('title', 'severity', 'user', 'dismissed', 'created_at')
    list_filter = ('severity', 'dismissed', 'created_at')
    search_fields = ('title', 'message', 'user__username')