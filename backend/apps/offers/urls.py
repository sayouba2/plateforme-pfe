from django.urls import path

from . import views

urlpatterns = [
    path("company/offers", views.OffresEntrepriseView.as_view(), name="offres-entreprise"),
    path(
        "company/offers/<int:pk>",
        views.OffreEntrepriseView.as_view(),
        name="offre-entreprise",
    ),
]
