from django.urls import path
from . import views

urlpatterns = [
    # Pages
    path('', views.index_view, name='index'),
    path('dashboard/', views.dashboard_view, name='dashboard'),
    path('saferoute/', views.saferoute_view, name='saferoute'),
    path('report/', views.report_view, name='report'),
    path('feed/', views.feed_view, name='feed'),
    path('alerts/', views.alerts_view, name='alerts'),
    path('profile/', views.profile_view, name='profile'),
    path('logout/', views.logout_redirect_view, name='logout'),

    # Auth APIs
    path('api/auth/login/', views.api_login, name='api_login'),
    path('api/auth/register/', views.api_register, name='api_register'),
    path('api/auth/logout/', views.api_logout, name='api_logout'),

    # App State, Profile & Preferences APIs
    path('api/init/', views.api_init, name='api_init'),
    path('api/profile/', views.api_update_profile, name='api_update_profile'),
    path('api/profile/password/', views.api_change_password, name='api_change_password'),
    path('api/coords/', views.api_save_coords, name='api_save_coords'),
    path('api/preferences/', views.api_save_preferences, name='api_save_preferences'),

    # Reports & Alerts APIs
    path('api/reports/', views.api_reports, name='api_reports'),
    path('api/reports/<int:report_id>/upvote/', views.api_upvote_report, name='api_upvote_report'),
    path('api/reports/<int:report_id>/delete/', views.api_delete_report, name='api_delete_report'),
    path('api/alerts/', views.api_alerts, name='api_alerts'),
    path('api/alerts/<str:alert_key>/dismiss/', views.api_dismiss_alert, name='api_dismiss_alert'),
]